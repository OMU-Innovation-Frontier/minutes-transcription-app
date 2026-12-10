import { describe, expect, it, vi } from 'vitest';
import { meetingShare, updateRecordingShare, type MeetingShare, type ShareStorage } from '../src/sharing/meetingShare.js';
import { verifyGoogleShareIdentity } from '../src/sharing/googleIdentity.js';

const origin = 'https://minutes.example.test';
const host = { id: 'owner', email: 'owner@example.test' };
const guest = { id: 'guest', email: 'guest@example.test' };
const other = { id: 'other', email: 'other@example.test' };
const file = '%PDF-1.4\nSynthetic example';
const materials = [
  { kind: 'link', href: 'https://docs.example.test/agenda' },
  { kind: 'file', name: '会議資料.pdf', base64: Buffer.from(file).toString('base64') },
];
const shareInputs = { title: '会議資料', recipient: guest.email, materials };

function setup() {
  let clock = 100_000;
  const rows = new Map<string, MeetingShare>();
  const download = vi.fn();
  const reserveCreate = vi.fn(async () => true);
  const verify = vi.fn(async () => host as typeof host | null);
  function locate(digest: string): ShareStorage {
    return {
      async create(value) { if (rows.has(digest)) return false; rows.set(digest, value); return true; },
      async get() { return rows.get(digest); },
      async download(index) {
        download();
        const item = rows.get(digest)?.materials[index];
        return item?.kind === 'file' ? item.base64 : undefined;
      },
      async updateRecording(update) {
        const value = rows.get(digest);
        const result = updateRecordingShare(value, update);
        if (!result) return false;
        rows.set(digest, result);
        return true;
      },
      async publish(owner, summary) {
        const row = rows.get(digest); if (row?.owner !== owner) return false;
        row.summary = summary; return true;
      },
      async revoke(owner) {
        if (rows.get(digest)?.owner !== owner) return false;
        return rows.delete(digest);
      },
    };
  }
  const call = (action: string, invitation = '', body?: unknown, index = '', requestOrigin = origin) => meetingShare(
    new Request(origin + '/api/meeting-share', {
      method: 'POST', headers: {
        'origin': requestOrigin, 'content-type': 'application/json', 'x-meeting-share': invitation,
        'x-meeting-share-action': action, 'x-meeting-share-file': index,
      }, body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { origin, locate, verify, reserveCreate, now: () => clock },
  );
  async function create(autoPublishFinal = false) {
    const response = await call('create', '', { ...shareInputs, ...(autoPublishFinal ? { autoPublishFinal: true } : {}) });
    expect(response.status).toBe(201);
    const { invitation, expiresAt } = await response.json();
    expect(rows.has(invitation)).toBe(false);
    return { invitation: invitation as string, expiresAt: expiresAt as number };
  }
  return { call, create, verify, reserveCreate, download, rows, expireAt: (time: number) => { clock = time; } };
}

describe('meeting share boundary', () => {
  it('lets only the verified invitee view and download the selected materials and read the later summary', async () => {
    const { call, create, verify, download } = setup();
    const { invitation } = await create();
    verify.mockResolvedValue(other);
    expect((await call('view', invitation)).status).toBe(404);
    expect((await call('download', invitation, undefined, '1')).status).toBe(404);
    expect(download).not.toHaveBeenCalled();

    verify.mockResolvedValue(guest);
    const view = await call('view', invitation);
    expect(view.headers.get('cache-control')).toContain('no-store');
    const info = await view.json();
    expect(info).toMatchObject({ role: 'guest', summary: null, materials: [
      materials[0], { name: '会議資料.pdf', index: 1 },
    ] });
    expect(JSON.stringify(info)).not.toContain('base64');
    expect(info).not.toHaveProperty('recipient');
    const response = await call('download', invitation, undefined, '1');
    expect(response.headers.get('content-disposition')).toMatch(/^attachment;/u);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(await response.text()).toBe(file);
    expect((await call('publish', invitation, { summary: '未許可の書き込み' })).status).toBe(404);
    expect((await call('revoke', invitation)).status).toBe(404);

    verify.mockResolvedValue(host);
    expect((await call('publish', invitation, { summary: '次回の日程を決めた。' })).status).toBe(204);
    verify.mockResolvedValue(guest);
    expect(await (await call('view', invitation)).json()).toMatchObject({ summary: '次回の日程を決めた。' });
  });

  it('allows verified link holders to read and download but not manage the share', async () => {
    const { call, verify, expireAt } = setup();
    const response = await call('create', '', { title: shareInputs.title, materials, audience: 'link' });
    expect(response.status).toBe(201);
    const { invitation, expiresAt } = await response.json();
    expect(await (await call('view', invitation)).json()).toMatchObject({ role: 'owner', audience: 'link' });
    expect((await call('publish', invitation, { summary: '共有する要約' })).status).toBe(204);
    verify.mockResolvedValue(other);
    expect(await (await call('view', invitation)).json()).toMatchObject({
      role: 'guest', audience: 'link', summary: '共有する要約',
    });
    expect(await (await call('download', invitation, undefined, '1')).text()).toBe(file);
    expect((await call('publish', invitation, { summary: '未許可の要約' })).status).toBe(404);
    expect((await call('revoke', invitation)).status).toBe(404);
    expect((await call('view', 'A'.repeat(43))).status).toBe(404);
    verify.mockResolvedValue(null);
    expect((await call('view', invitation)).status).toBe(401);
    verify.mockResolvedValue(other);
    expireAt(expiresAt);
    expect((await call('view', invitation)).status).toBe(404);
  });

  it.each([
    { recipient: '' },
    { audience: 'account', recipient: 'bad email' },
    { audience: 'link', recipient: guest.email },
    { audience: 'unknown', recipient: guest.email },
    { recipient: null },
  ])('never broadens an ambiguous recipient request: %j', async (target) => {
    const { call, rows } = setup();
    expect((await call('create', '', { title: shareInputs.title, materials, ...target })).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  it('still limits an explicitly specified account and lets the owner revoke a link share', async () => {
    const { call, verify } = setup();
    const restricted = await call('create', '', { ...shareInputs, audience: 'account' });
    const linked = await call('create', '', { title: shareInputs.title, materials, audience: 'link' });
    expect(restricted.status).toBe(201);
    expect(linked.status).toBe(201);
    const accountToken = (await restricted.json()).invitation;
    const linkToken = (await linked.json()).invitation;
    expect((await call('revoke', linkToken)).status).toBe(204);
    verify.mockResolvedValue(other);
    expect((await call('view', accountToken)).status).toBe(404);
    expect((await call('view', linkToken)).status).toBe(404);
    verify.mockResolvedValue(guest);
    expect(await (await call('view', accountToken)).json()).toMatchObject({ role: 'guest', audience: 'account' });
  });

  it('denies access after owner revocation, even if a client presents an old invitation', async () => {
    const { call, create, verify } = setup();
    const { invitation } = await create();
    expect((await call('revoke', invitation)).status).toBe(204);
    const second = await call('create', invitation, shareInputs);
    expect((await second.json()).invitation).not.toEqual(invitation);
    verify.mockResolvedValue(guest);
    expect((await call('view', invitation)).status).toBe(404);
    expect((await call('download', invitation, undefined, '1')).status).toBe(404);
  });

  it('denies expired, unsigned and cross-origin access', async () => {
    const { call, create, verify, expireAt } = setup();
    const { invitation, expiresAt } = await create();
    verify.mockResolvedValue(null);
    expect((await call('view', invitation)).status).toBe(401);
    expect((await call('view', invitation, undefined, '', 'https://unrelated.example.test')).status).toBe(403);
    verify.mockResolvedValue(guest);
    expireAt(expiresAt);
    expect((await call('view', invitation)).status).toBe(404);
  });

  it('does not store materials when the creator is over the sharing limit', async () => {
    const { call, rows, reserveCreate } = setup();
    reserveCreate.mockResolvedValue(false);
    expect((await call('create', '', shareInputs)).status).toBe(429);
    expect(rows.size).toBe(0);
  });

  it.each([
    { kind: 'link', href: 'http://docs.example.test/' },
    { kind: 'link', href: 'https://name:word@docs.example.test/' },
    { kind: 'file', name: 'not-a-pdf.pdf', base64: Buffer.from('<html>').toString('base64') },
    { kind: 'file', name: 'invalid.pdf', base64: 'AAAA====' },
    { kind: 'file', name: '../会議資料.pdf', base64: materials[1]?.base64 },
  ])('rejects invalid material without writing shared data: %j', async (material) => {
    const { call, rows } = setup();
    expect((await call('create', '', { ...shareInputs, materials: [material] })).status).toBe(400);
    expect(rows.size).toBe(0);
  });
});

describe('Google share identity', () => {
  it('uses confirmed Google identity from the configured authentication server', async () => {
    const account = {
      ...guest, email_confirmed_at: '2026-01-01',
      identities: [{ provider: 'google', identity_data: { email: guest.email, email_verified: true } }],
    };
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(account))
      .mockResolvedValueOnce(Response.json({ ...account, identities: [{ provider: 'email' }] }))
      .mockResolvedValueOnce(Response.json({ ...account, email: host.email }));
    const request = new Request(origin, { headers: { authorization: 'Bearer synthetic.test.value' } });
    const verify = () => verifyGoogleShareIdentity(request, 'https://project.supabase.co', 'sb_publishable_fixture', send);
    expect(await verify()).toEqual(guest);
    expect(send.mock.calls[0]?.[0]?.toString()).toBe('https://project.supabase.co/auth/v1/user');
    expect(await verify()).toBeNull();
    expect(await verify()).toBeNull();
  });
});

it('does not follow redirects from the identity endpoint in a Cloudflare-compatible request', async () => {
  const request = new Request(origin, { headers: { authorization: 'Bearer synthetic.test.value' } });
  const send = vi.fn<typeof fetch>().mockImplementation(async (_input, options) => {
    if (options?.redirect !== 'manual') throw new TypeError('Unsupported redirect mode');
    return new Response(null, { status: 307, headers: { location: 'https://unrelated.example.test/' } });
  });
  await expect(verifyGoogleShareIdentity(request, 'https://project.supabase.co', 'sb_publishable_fixture', send))
    .rejects.toThrow('Unexpected account verification redirect');
  expect(send).toHaveBeenCalledTimes(1);
});

it('automatically publishes only to an eligible owner-bound share and preserves manual edits', async () => {
  const { call, create, verify, expireAt } = setup();
  const legacy = await create();
  const eligible = await create(true);
  const expired = await create(true);
  const reference = { meetingId: 'fixture-meeting' };
  const summary = { version: 1, overview: '合成の概要', agenda: [], keyPoints: [], decisions: [],
    unresolvedItems: [], actionItems: [], nextChecks: [] };
  const final = { ...reference, summary };
  expect((await call('bind-recording', legacy.invitation, reference)).status).toBe(404);
  expect((await call('publish-final', eligible.invitation, final)).status).toBe(409);

  verify.mockResolvedValue(guest);
  expect((await call('bind-recording', eligible.invitation, reference)).status).toBe(404);
  expect((await call('publish-final', eligible.invitation, final)).status).toBe(404);
  verify.mockResolvedValue(host);
  expect((await call('bind-recording', eligible.invitation, reference)).status).toBe(204);
  expect((await call('bind-recording', eligible.invitation, { meetingId: 'wrong' })).status).toBe(409);
  expect((await call('publish-final', eligible.invitation, { ...final, meetingId: 'wrong' })).status).toBe(409);
  expect((await call('publish-final', eligible.invitation, { ...final, summary: '生の文字起こし' })).status).toBe(400);
  expect((await call('publish-final', eligible.invitation, final)).status).toBe(204);

  verify.mockResolvedValue(guest);
  const view = await (await call('view', eligible.invitation)).json();
  expect(view).toMatchObject({ summary: summary.overview, role: 'guest', audience: 'account' });
  expect(view).not.toHaveProperty('recordingId');
  expect((await (await call('view', legacy.invitation)).json()).summary).toBeNull();
  verify.mockResolvedValue(other);
  expect((await call('view', eligible.invitation)).status).toBe(404);
  verify.mockResolvedValue(host);
  expect((await call('publish', eligible.invitation, { summary: '手動で修正した要約' })).status).toBe(204);
  expect((await call('publish-final', eligible.invitation, final)).status).toBe(204);
  expect((await (await call('view', eligible.invitation)).json()).summary).toBe('手動で修正した要約');
  expect((await call('revoke', eligible.invitation)).status).toBe(204);
  expect((await call('publish-final', eligible.invitation, final)).status).toBe(404);

  expect((await call('bind-recording', expired.invitation, reference)).status).toBe(204);
  expect((await call('publish', expired.invitation, { summary: '先に手動公開した要約' })).status).toBe(204);
  expect((await call('publish-final', expired.invitation, final)).status).toBe(409);
  expireAt(expired.expiresAt);
  expect((await call('publish-final', expired.invitation, final)).status).toBe(404);
});
