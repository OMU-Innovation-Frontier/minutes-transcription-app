import { forgetMeetingInvitation, invitationUrl, keepMeetingInvitation } from '../account/meetingInvitation';
import type { FinalMeetingSummary } from '../../shared/summary';
import type { MeetingMaterial } from './meetingMaterials';
import { renderInvitationQr } from './invitationQr';
import './cloudShare.css';

const PATH = '/api/meeting-share';
const MAX_BYTES = 5 * 1024 * 1024;
const TOKEN = /^[A-Za-z0-9_-]{43}$/u;
type Action = 'create' | 'view' | 'download' | 'publish' | 'revoke' | 'bind-recording' | 'publish-final';

export type PublishSharedFinal = (summary: FinalMeetingSummary) => Promise<boolean>;

export interface CreatedMeetingShare {
  title: string;
  materials: readonly MeetingMaterial[];
  bindRecording: (meetingId: string) => Promise<PublishSharedFinal | undefined>;
}

export async function initializeCloudShare(
  selectedMaterials: () => readonly MeetingMaterial[],
  getAccessToken: () => Promise<string | undefined>,
  onOwnerShareChange?: (share: CreatedMeetingShare | undefined) => void,
): Promise<void> {
  const pending = keepMeetingInvitation();
  if ((await fetch(PATH, { method: 'HEAD', cache: 'no-store' })).status !== 204) return;
  function element<T extends HTMLElement>(id: string): T { return document.getElementById(id) as T; }
  const dialog = element<HTMLDialogElement>('cloud-share-dialog');
  const heading = element('cloud-share-title');
  const status = element('cloud-share-status');
  const create = element<HTMLFormElement>('cloud-share-create');
  const view = element('cloud-share-view');
  const owner = element('cloud-share-owner');
  const signIn = element<HTMLButtonElement>('cloud-share-sign-in');
  const open = element<HTMLButtonElement>('cloud-share-open');
  const manage = element<HTMLButtonElement>('cloud-share-manage');
  const close = element<HTMLButtonElement>('cloud-share-close');
  const publish = element<HTMLFormElement>('cloud-share-publish');
  const files = element('cloud-share-files');
  const link = element<HTMLInputElement>('cloud-share-url');
  const qr = element<HTMLCanvasElement>('cloud-share-qr');
  const qrToggle = element<HTMLButtonElement>('cloud-share-qr-toggle');
  function setQrVisible(visible: boolean): void {
    qr.hidden = !visible;
    qrToggle.setAttribute('aria-expanded', String(visible));
    qrToggle.textContent = visible ? 'QRコードを隠す' : 'QRコードを表示';
  }
  let invitation = '';
  let selection: readonly MeetingMaterial[] = [];
  let busy = false;
  let ownInvite = '';
  const ownerSlot = 'minutes-recently-created-share';
  try {
    const stored = sessionStorage.getItem(ownerSlot) ?? '';
    if (TOKEN.test(stored)) ownInvite = stored;
  } catch { /* optional */ }

  function saveOwnerInvite(value: string): void {
    ownInvite = value;
    manage.hidden = !value;
    try {
      if (value) sessionStorage.setItem(ownerSlot, value);
      else sessionStorage.removeItem(ownerSlot);
    } catch { /* optional */ }
  }

  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    files.replaceChildren();
    element('cloud-share-summary').textContent = '';
    setQrVisible(false);
    qr.width = 0;
    link.value = '';
    publish.reset();
  });

  async function request(
    action: Action, body?: object, index?: number, target = invitation, signal?: AbortSignal,
  ): Promise<Response> {
    const access = await getAccessToken();
    if (!access) return new Response(null, { status: 401 });
    const headers = new Headers({
      'authorization': 'Bearer ' + access, 'x-meeting-share-action': action,
      'x-meeting-share': target,
    });
    if (body) headers.set('content-type', 'application/json');
    if (index !== undefined) headers.set('x-meeting-share-file', String(index));
    return fetch(PATH, { method: 'POST', headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal });
  }

  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    dialog.setAttribute('aria-busy', 'true');
    close.disabled = true;
    try { await work(); }
    catch { status.textContent = '操作できませんでした。時間をおいて再度お試しください。'; }
    finally { busy = false; close.disabled = false; dialog.removeAttribute('aria-busy'); }
  }

  function failure(response: Response): void {
    status.textContent = response.status === 401 ? 'Googleでログインしてください。アカウント指定のリンクは、指定されたアカウントで開いてください。'
      : response.status === 404 ? 'このアカウントでは開けないか、共有が終了しています。'
      : response.status === 429 ? '今日の招待リンク作成上限に達しました。'
      : response.status === 400 ? '会議名・メール・資料の形式やサイズを確認してください。'
      : response.status === 413 ? '資料が大きすぎるため、5 MiB以内にしてお試しください。'
      : '共有処理が完了しませんでした（エラー ' + response.status + '）。';
    signIn.hidden = response.status !== 401;
  }

  function display(): void {
    if (!dialog.open) { dialog.showModal(); heading.focus(); }
    status.textContent = '';
    signIn.hidden = true;
  }

  async function load(): Promise<void> {
    display();
    view.hidden = true;
    status.textContent = '会議の共有を確認中…';
    const response = await request('view');
    if (!response.ok) { failure(response); return; }
    const item = await response.json() as {
      title: string; summary: string | null; role: string; expiresAt: number; audience?: 'link' | 'account';
      materials: ({ kind: 'file'; name: string; index: number } | { kind: 'link'; href: string })[];
    };
    heading.textContent = item.title;
    element('cloud-share-expiry').textContent = '共有期限：' + new Date(item.expiresAt).toLocaleDateString('ja-JP');
    element('cloud-share-summary').textContent = item.summary ?? '最終要約はまだ共有されていません。';
    files.replaceChildren();
    for (const material of item.materials) {
      const li = document.createElement('li');
      if (material.kind === 'link') {
        const href = URL.parse(material.href);
        if (href?.protocol !== 'https:' || href.username || href.password) continue;
        const anchor = document.createElement('a');
        anchor.href = href.href;
        anchor.textContent = href.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        li.append(anchor);
      } else {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary-button';
        button.textContent = 'ダウンロード：' + material.name;
        button.addEventListener('click', () => void run(async () => {
          const download = await request('download', undefined, material.index);
          if (!download.ok) { failure(download); return; }
          const resource = URL.createObjectURL(await download.blob());
          const anchor = document.createElement('a');
          anchor.href = resource;
          anchor.download = material.name;
          anchor.click();
          window.setTimeout(() => URL.revokeObjectURL(resource), 30_000);
        }));
        li.append(button);
      }
      files.append(li);
    }
    create.hidden = true;
    view.hidden = false;
    owner.hidden = item.role !== 'owner';
    element('cloud-share-audience').textContent = item.role !== 'owner' ? '' : item.audience === 'link'
      ? '閲覧できる人：リンクを持ち、入室とGoogleログインを済ませた人'
      : '閲覧できる人：指定したGoogleアカウントのみ';
    link.value = item.role === 'owner' ? invitationUrl(invitation) : '';
    setQrVisible(false);
    const summary = publish.elements.namedItem('summary') as HTMLTextAreaElement;
    summary.value = item.role === 'owner' ? item.summary ?? '' : '';
    status.textContent = '';
    // Save for authentication callbacks, not as a permanently sticky destination.
    forgetMeetingInvitation();
  }

  open.hidden = false;
  manage.hidden = !ownInvite;
  manage.addEventListener('click', () => {
    if (busy || !ownInvite) return;
    invitation = ownInvite;
    create.hidden = true;
    heading.textContent = '会議の共有';
    void run(load);
  });
  open.addEventListener('click', () => {
    if (busy) return;
    invitation = '';
    selection = selectedMaterials();
    heading.textContent = '会議資料を共有';
    view.hidden = true;
    create.hidden = true;
    display();
    if (!selection.length || selection.length > 6) {
      status.textContent = '共有する資料を1〜6件追加してください。';
      return;
    }
    create.hidden = false;
    const list = element('cloud-share-selection');
    list.replaceChildren(...selection.map((material) => {
      const item = document.createElement('li');
      item.textContent = 'file' in material ? material.file.name : material.url;
      return item;
    }));
  });
  signIn.addEventListener('click', () => {
    const account = document.querySelector<HTMLDialogElement>('#account-dialog');
    if (account && !account.open) account.showModal();
  });
  create.addEventListener('submit', event => {
    event.preventDefault();
    void run(async () => {
      const fields = new FormData(create);
      const size = selection.reduce((bytes, material) => bytes + ('file' in material ? material.file.size : 0), 0);
      if (size > MAX_BYTES) { status.textContent = 'ファイルは合計5 MiB以内にしてください。'; return; }
      if (selection.some(material => 'url' in material && !material.url.startsWith('https://'))) {
        status.textContent = '共有リンクには https:// のURLを使ってください。';
        return;
      }
      status.textContent = '招待リンクを作成中…';
      const materials = await Promise.all(selection.map(async material => 'file' in material
        ? { kind: 'file', name: material.file.name, base64: await encode(material.file) }
        : { kind: 'link', href: material.url })).catch(() => null);
      if (!materials) { status.textContent = '資料を読み込めませんでした。ファイルを選び直してください。'; return; }
      const title = String(fields.get('title') ?? '').trim();
      const response = await request('create', { title, audience: 'link', materials, autoPublishFinal: true }).catch(() => null);
      if (!response) { status.textContent = '共有サーバーに接続できませんでした。通信状況を確認してください。'; return; }
      if (!response.ok) { failure(response); return; }
      const result = await response.json() as { invitation: string };
      if (!TOKEN.test(result.invitation)) throw new Error('Invalid invitation');
      invitation = result.invitation;
      saveOwnerInvite(invitation);
      const createdInvitation = invitation;
      onOwnerShareChange?.({
        title, materials: selection,
        bindRecording: async meetingId => {
          const bound = await request('bind-recording', { meetingId }, undefined, createdInvitation, AbortSignal.timeout(10_000));
          if (bound.status !== 204) return undefined;
          return async summary => (await request(
            'publish-final', { meetingId, summary }, undefined, createdInvitation, AbortSignal.timeout(10_000),
          )).status === 204;
        },
      });
      selection = [];
      create.reset();
      await load();
      if (!view.hidden) status.textContent = '共有リンクを作成しました。';
    });
  });
  qrToggle.addEventListener('click', () => {
    if (!qr.hidden) { setQrVisible(false); return; }
    if (!link.value) return;
    if (!renderInvitationQr(qr, link.value)) {
      status.textContent = 'QRコードを表示できませんでした。共有リンクをコピーしてください。';
      return;
    }
    setQrVisible(true);
  });
  element('cloud-share-copy').addEventListener('click', () => void run(async () => {
    try { await navigator.clipboard.writeText(link.value); status.textContent = 'リンクをコピーしました。'; }
    catch { link.focus(); link.select(); status.textContent = '招待リンクを選択しました。コピーして共有してください。'; }
  }));
  publish.addEventListener('submit', event => {
    event.preventDefault();
    void run(async () => {
      const response = await request('publish', { summary: new FormData(publish).get('summary') });
      if (!response.ok) { failure(response); return; }
      await load();
      if (!view.hidden) status.textContent = '最終要約を共有しました。';
    });
  });
  element('cloud-share-revoke').addEventListener('click', () => void run(async () => {
    const response = await request('revoke');
    if (!response.ok) { failure(response); return; }
    if (invitation === ownInvite) {
      saveOwnerInvite('');
      onOwnerShareChange?.(undefined);
    }
    invitation = '';
    link.value = '';
    view.hidden = true;
    status.textContent = '共有を取り消しました。';
    heading.focus();
  }));
  window.addEventListener('hashchange', () => {
    if (!new URLSearchParams(location.hash.slice(1)).has('meeting-invite') || busy) return;
    const next = keepMeetingInvitation();
    if (!next) return;
    invitation = next;
    create.hidden = true;
    heading.textContent = '会議の共有';
    void run(load);
  });
  if (pending) {
    invitation = pending;
    await run(load);
  }
}

async function encode(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 12_288) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 12_288))));
  }
  return chunks.join('');
}
