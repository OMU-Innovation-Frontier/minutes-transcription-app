import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { initializeCloudShare } from './cloudShare';

vi.mock('./invitationQr', () => ({ renderInvitationQr: () => true }));

afterEach(() => {
  document.body.replaceChildren();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ['', { audience: 'link' }, 'リンクを持ち'],
  ['guest@example.test', { audience: 'account', recipient: 'guest@example.test' }, '指定したGoogleアカウント'],
])('creates a share and displays its audience (recipient %s)', async (address, target, audienceText) => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const dialog = document.querySelector<HTMLDialogElement>('#cloud-share-dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  const token = 'A'.repeat(43);
  const fetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'HEAD') return new Response(null, { status: 204 });
    if (init?.body) return Response.json({ invitation: token }, { status: 201 });
    return Response.json({
      title: 'テスト会議', summary: null, role: 'owner', audience: target.audience,
      expiresAt: Date.now() + 60_000, materials: [],
    });
  });
  vi.stubGlobal('fetch', fetch);
  await initializeCloudShare(() => [{ url: 'https://example.test/agenda' }], async () => 'fixture-token');
  document.querySelector<HTMLButtonElement>('#cloud-share-open')!.click();
  const form = document.querySelector<HTMLFormElement>('#cloud-share-create')!;
  const recipient = form.querySelector<HTMLInputElement>('[name="recipient"]')!;
  expect(recipient.required).toBe(false);
  recipient.value = address;
  form.querySelector<HTMLInputElement>('[name="title"]')!.value = 'テスト会議';
  expect(form.checkValidity()).toBe(true);
  form.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
  await vi.waitFor(() => {
    expect(document.querySelector<HTMLInputElement>('#cloud-share-url')!.value).toContain('#meeting-invite=' + token);
    expect(document.querySelector<HTMLElement>('#cloud-share-qr')!.hidden).toBe(false);
    expect(document.querySelector('#cloud-share-audience')?.textContent).toContain(audienceText);
  });
  const payload = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));
  expect(payload).toEqual({ title: 'テスト会議', materials: [{ kind: 'link', href: 'https://example.test/agenda' }], ...target, autoPublishFinal: true });
});
