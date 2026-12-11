import { Buffer } from 'node:buffer';
import { validateFinalMeetingSummary } from '../../../shared/summary.js';

export const SHARE_PREFIX = '/api/meeting-share';
const DAY = 86_400_000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 7 * 1024 * 1024;
const MAX_SUMMARY = 40_000;
const SECRET = /^[A-Za-z0-9_-]{43}$/u;

export interface ShareIdentity { id: string; email: string }
type LinkMaterial = { kind: 'link'; href: string };
type FileMaterial = { kind: 'file'; name: string; base64: string; mediaType: string };
type Material = LinkMaterial | FileMaterial;
export interface MeetingShare {
  owner: string;
  // Null is written only for an explicitly requested link audience.
  recipient: string | null;
  title: string;
  materials: Material[];
  summary: string | null;
  expiresAt: number;
  autoPublishFinal?: true;
  recordingId?: string;
  finalPublished?: true;
}

export type ShareManifest = Omit<MeetingShare, 'materials'> & {
  materials: (LinkMaterial | Omit<FileMaterial, 'base64'>)[];
};
export type RecordingShareUpdate =
  | { owner: string; meetingId: string; now: number }
  | { owner: string; meetingId: string; now: number; summary: string };

export function updateRecordingShare<T extends Omit<MeetingShare, 'materials'>>(
  value: T | undefined, update: RecordingShareUpdate,
): T | undefined {
  if (!value?.autoPublishFinal || value.owner !== update.owner || value.expiresAt <= update.now) return undefined;
  if ('summary' in update) {
    if (value.recordingId !== update.meetingId) return undefined;
    if (value.finalPublished) return value;
    return value.summary === null ? { ...value, summary: update.summary, finalPublished: true } : undefined;
  }
  if (value.recordingId) return value.recordingId === update.meetingId ? value : undefined;
  return { ...value, recordingId: update.meetingId };
}

export interface ShareStorage {
  create(value: MeetingShare): Promise<boolean>;
  get(): Promise<ShareManifest | undefined>;
  download(index: number): Promise<string | undefined>;
  updateRecording(update: RecordingShareUpdate): Promise<boolean>;
  publish(owner: string, summary: string, now: number): Promise<boolean>;
  revoke(owner: string, now: number): Promise<boolean>;
}

type Services = {
  verify(request: Request): Promise<ShareIdentity | null>;
  locate(digest: string): ShareStorage;
  reserveCreate(owner: string, now: number): Promise<boolean>;
  origin: string;
  now?: () => number;
};

const headers = {
  'cache-control': 'no-store, private',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

function reply(status: number, data?: unknown): Response {
  return data === undefined ? new Response(null, { status, headers }) : Response.json(data, { status, headers });
}

export async function meetingShare(request: Request, services: Services): Promise<Response> {
  const url = new URL(request.url);
  if (url.origin !== services.origin || url.pathname !== SHARE_PREFIX) return reply(404);
  if (request.headers.get('origin') !== services.origin) return reply(403);
  if (request.method !== 'POST') return reply(405);
  const secret = request.headers.get('x-meeting-share') ?? '';
  const action = request.headers.get('x-meeting-share-action');
  if (action !== 'create' && action !== 'view' && action !== 'download'
    && action !== 'publish' && action !== 'revoke' && action !== 'bind-recording' && action !== 'publish-final') return reply(400);
  if (action !== 'create' && !SECRET.test(secret)) return reply(404);
  const user = await services.verify(request);
  if (!user) return reply(401);

  const now = (services.now ?? Date.now)();
  if (action === 'create') {
    const input = await readBody(request);
    const item = validateShare(input, user, now);
    if (!item) return reply(400);
    if (!await services.reserveCreate(user.id, now)) return reply(429);
    const invitation = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const storage = await locate(invitation);
    return await storage.create(item) ? reply(201, { invitation, expiresAt: item.expiresAt }) : reply(409);
  }

  const storage = await locate(secret);
  const item = await storage.get();
  const owner = item?.owner === user.id;
  const email = normalizeEmail(user.email);
  if (!item || item.expiresAt <= now || (!owner && (!email
    || (item.recipient !== null && item.recipient !== email)))) return reply(404);
  if (action === 'bind-recording' || action === 'publish-final') {
    if (!owner || !item.autoPublishFinal) return reply(404);
    const input = record(await readBody(request, action === 'bind-recording' ? 1024 : 250_000));
    const meetingId = input?.meetingId;
    if (typeof meetingId !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/u.test(meetingId)) return reply(400);
    const update = { owner: user.id, meetingId, now: (services.now ?? Date.now)() };
    if (action === 'bind-recording') {
      return await storage.updateRecording(update) ? reply(204) : reply(409);
    }
    let summary: string | undefined;
    try { summary = boundedText(formatFinalSummary(input?.summary), MAX_SUMMARY); } catch { return reply(400); }
    if (!summary) return reply(400);
    return await storage.updateRecording({ ...update, summary }) ? reply(204) : reply(409);
  }
  if (action === 'revoke') return owner && await storage.revoke(user.id, now) ? reply(204) : reply(404);
  if (action === 'publish') {
    if (!owner) return reply(404);
    const input = await readBody(request, 250_000);
    const summary = boundedText(record(input)?.summary, MAX_SUMMARY);
    if (!summary) return reply(400);
    return await storage.publish(user.id, summary, now) ? reply(204) : reply(404);
  }
  if (action === 'download') {
    const index = request.headers.get('x-meeting-share-file') ?? '';
    if (!/^[0-5]$/u.test(index)) return reply(404);
    const material = item.materials[Number(index)];
    if (material?.kind !== 'file') return reply(404);
    const base64 = await storage.download(Number(index));
    if (!base64) return reply(404);
    return new Response(new Uint8Array(Buffer.from(base64, 'base64')), {
      headers: {
        ...headers,
        'content-type': 'application/octet-stream',
        'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(material.name).replace(/[!'()*]/gu, c => '%' + c.charCodeAt(0).toString(16)),
        'content-security-policy': "default-src 'none'; sandbox",
      },
    });
  }
  return reply(200, {
    title: item.title, summary: item.summary, expiresAt: item.expiresAt,
    role: owner ? 'owner' : 'guest',
    audience: item.recipient === null ? 'link' : 'account',
    materials: item.materials.map((material, index) => material.kind === 'link' ? material : {
      kind: material.kind, name: material.name, mediaType: material.mediaType, index,
    }),
  });

  async function locate(invitation: string): Promise<ShareStorage> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(invitation));
    return services.locate(Buffer.from(digest).toString('hex'));
  }
}

function normalizeEmail(input: unknown): string {
  if (typeof input !== 'string') return '';
  const value = input.trim().toLowerCase();
  return value.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(value) ? value : '';
}

function record(input: unknown): Record<string, unknown> | undefined {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : undefined;
}

function boundedText(input: unknown, max: number): string | undefined {
  if (typeof input !== 'string' || input.length > max || /\p{Cs}/u.test(input)) return undefined;
  return input.trim() || undefined;
}

function validateShare(input: unknown, user: ShareIdentity, now: number): MeetingShare | undefined {
  const data = record(input);
  if (!data || (data.audience !== undefined && data.audience !== 'account' && data.audience !== 'link')) return undefined;
  const linked = data.audience === 'link';
  if (linked && data.recipient !== undefined) return undefined;
  const recipient = linked ? null : normalizeEmail(data.recipient);
  const title = boundedText(data?.title, 120);
  if ((!linked && (!recipient || recipient === normalizeEmail(user.email))) || !title || !Array.isArray(data.materials)
    || data.materials.length < 1 || data.materials.length > 6) return undefined;
  let total = 0;
  const materials: Material[] = [];
  for (const entry of data.materials) {
    const value = record(entry);
    if (value?.kind === 'link') {
      const href = boundedText(value.href, 2048);
      const url = href ? URL.parse(href) : null;
      if (!url || url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) return undefined;
      materials.push({ kind: 'link', href: url.href });
    } else if (value?.kind === 'file') {
      const name = boundedText(value.name, 120);
      const base64 = typeof value.base64 === 'string' ? value.base64 : '';
      if (!name || /[/\\\p{Cc}\p{Cf}]/u.test(name) || base64.length === 0
        || base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 || base64.length % 4 !== 0
        || /[^A-Za-z0-9+/=]/u.test(base64)) return undefined;
      const decoded = Buffer.from(base64, 'base64');
      if (decoded.toString('base64') !== base64) return undefined;
      total += decoded.length;
      if (total > MAX_FILE_BYTES) return undefined;
      const magic = decoded.subarray(0, 8).toString('hex');
      const ext = name.split('.').at(-1)?.toLowerCase();
      const mediaType = ext === 'pdf' && magic.startsWith('255044462d') ? 'application/pdf'
        : ext === 'docx' && magic.startsWith('504b0304') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'doc' && magic === 'd0cf11e0a1b11ae1' ? 'application/msword' : null;
      if (!mediaType) return undefined;
      materials.push({ kind: 'file', name, base64, mediaType });
    } else return undefined;
  }
  return {
    owner: user.id, recipient, title, materials, summary: null, expiresAt: now + 30 * DAY,
    ...(data.autoPublishFinal === true ? { autoPublishFinal: true } : {}),
  };
}

function formatFinalSummary(value: unknown): string {
  const summary = validateFinalMeetingSummary(value);
  const sections = [
    { title: '議題', lines: summary.agenda.map(item => item.text) },
    { title: '要点', lines: summary.keyPoints.map(item => item.text) },
    { title: '決定事項', lines: summary.decisions.map(item => item.text) },
    { title: '未解決事項', lines: summary.unresolvedItems.map(item => item.text) },
    { title: 'TODO', lines: summary.actionItems.map(item => [item.task, item.assignee, item.dueDate].filter(Boolean).join(' / ')) },
    { title: '次回確認事項', lines: summary.nextChecks.map(item => item.text) },
  ];
  return [summary.overview, ...sections.filter(section => section.lines.length)
    .map(section => [section.title, ...section.lines.map(line => '- ' + line)].join('\n'))].filter(Boolean).join('\n\n');
}

async function readBody(request: Request, max = MAX_REQUEST_BYTES): Promise<unknown> {
  if (request.headers.get('content-type') !== 'application/json' || !request.body) return null;
  const length = Number(request.headers.get('content-length') ?? 0);
  if (!Number.isSafeInteger(length) || length < 0 || length > max) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
