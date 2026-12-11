import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { initializeCloudShare } from './cloudShare';

vi.mock('./invitationQr', () => ({ renderInvitationQr: () => true }));

afterEach(() => {
  document.body.replaceChildren();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('creates a URL and QR without a recipient and enables final-summary sharing', async () => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const dialog = document.querySelector<HTMLDialogElement>('#cloud-share-dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  const token = 'A'.repeat(43);
  const fetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'HEAD') return new Response(null, { status: 204 });
    if (init?.body) return Response.json({ invitation: token }, { status: 201 });
    return Response.json({
      title: 'テスト会議', summary: null, role: 'owner', audience: 'link',
      expiresAt: Date.now() + 60_000, materials: [],
    });
  });
  vi.stubGlobal('fetch', fetch);
  await initializeCloudShare(() => [{ url: 'https://example.test/agenda' }], async () => 'fixture-token');
  document.querySelector<HTMLButtonElement>('#cloud-share-open')!.click();
  const form = document.querySelector<HTMLFormElement>('#cloud-share-create')!;
  expect(form.querySelector('[name="recipient"]')).toBeNull();
  form.querySelector<HTMLInputElement>('[name="title"]')!.value = 'テスト会議';
  expect(form.checkValidity()).toBe(true);
  form.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
  await vi.waitFor(() => {
    expect(document.querySelector<HTMLInputElement>('#cloud-share-url')!.value).toContain('#meeting-invite=' + token);
    expect(document.querySelector<HTMLElement>('#cloud-share-qr')!.hidden).toBe(true);
    expect(document.querySelector('#cloud-share-audience')?.textContent).toContain('リンクを持ち');
  });
  const toggle = document.querySelector<HTMLButtonElement>('#cloud-share-qr-toggle')!;
  const qr = document.querySelector<HTMLCanvasElement>('#cloud-share-qr')!;
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.click();
  expect(qr.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  toggle.click();
  expect(qr.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  const payload = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));
  expect(payload).toEqual({ title: 'テスト会議', materials: [{ kind: 'link', href: 'https://example.test/agenda' }], audience: 'link', autoPublishFinal: true });
});
