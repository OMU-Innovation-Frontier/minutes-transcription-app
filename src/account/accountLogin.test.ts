import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initializeAccountLogin } from './accountLogin';

const { createAccountClient } = vi.hoisted(() => ({ createAccountClient: vi.fn() }));
vi.mock('./accountClient', () => ({ createAccountClient, beginGoogleSignIn: vi.fn() }));

type Session = { user: { email: string; user_metadata: Record<string, unknown> } };
const photo = 'https://lh3.googleusercontent.com/synthetic-profile';
const profile = () => document.querySelector<HTMLButtonElement>('#account-profile')!;
const image = () => profile().querySelector('img');

function mockAuth(metadata?: Record<string, unknown>) {
  let session: Session | null = metadata ? { user: { email: 'sample@example.test', user_metadata: metadata } } : null;
  let notify: (session: Session | null) => void;
  const auth = {
    onAuthStateChange: vi.fn((callback: (event: string, value: Session | null) => void) => {
      notify = value => callback('SIGNED_IN', value);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    getSession: vi.fn(async () => { notify(session); return { error: null }; }),
    exchangeCodeForSession: vi.fn(async () => { notify(session); return { data: { session }, error: null }; }),
    signOut: vi.fn(async () => { session = null; notify(null); return { error: null }; }),
    dispose: vi.fn(async () => undefined),
  };
  createAccountClient.mockReturnValue({ auth });
  return auth;
}

beforeEach(() => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  vi.stubEnv('VITE_ACCOUNT_SUPABASE_URL', 'https://synthetic-project.supabase.co');
  const dialog = document.querySelector<HTMLDialogElement>('#account-dialog')!;
  dialog.showModal = () => { dialog.open = true; };
});

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  window.history.replaceState(null, '', '/');
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('loads the photo after the mocked OAuth callback and keeps the accessible account button', async () => {
  const auth = mockAuth({ avatar_url: photo });
  window.history.replaceState(null, '', '/#account_code=synthetic');
  initializeAccountLogin();

  await vi.waitFor(() => expect(profile().hidden).toBe(false));
  expect(auth.exchangeCodeForSession).toHaveBeenCalledOnce();
  expect(window.location.hash).toBe('');
  expect(image()?.hidden).toBe(true);
  expect(image()?.referrerPolicy).toBe('no-referrer');
  image()?.dispatchEvent(new Event('load'));
  expect(image()?.hidden).toBe(false);
  expect(profile().getAttribute('aria-label')).toBe('Google アカウント');
  expect(image()?.alt).toBe('');
});

it('restores the saved photo after reload and removes it after Google logout', async () => {
  const auth = mockAuth({ picture: photo });
  vi.stubEnv('VITE_ACCOUNT_SUPABASE_URL', '');
  vi.stubEnv('VITE_ACCOUNT_SUPABASE_PUBLISHABLE_KEY', '');
  initializeAccountLogin({ origin: 'https://synthetic-project.supabase.co', publishableKey: 'sb_publishable_synthetic_example' });
  await vi.waitFor(() => expect(image()?.getAttribute('src')).toBe(photo));
  expect(auth.getSession).toHaveBeenCalledOnce();

  profile().click();
  expect(document.querySelector<HTMLDialogElement>('#account-dialog')?.open).toBe(true);
  const signOut = document.querySelector<HTMLButtonElement>('#account-sign-out')!;
  await vi.waitFor(() => expect(signOut.disabled).toBe(false));
  const previous = image();
  signOut.click();

  await vi.waitFor(() => expect(profile().hidden).toBe(true));
  previous?.dispatchEvent(new Event('load'));
  expect(image()).toBeNull();
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

it.each([{}, { avatar_url: 'https://images.example.test/untrusted' }])(
  'keeps the person icon when the photo is absent or outside the allowed origins (%j)',
  async metadata => {
    mockAuth(metadata);
    initializeAccountLogin();
    await vi.waitFor(() => expect(profile().hidden).toBe(false));
    expect(image()).toBeNull();
    expect(profile().querySelector('svg')).not.toBeNull();
  },
);

it('keeps the person icon when the image request fails', async () => {
  mockAuth({ picture: photo });
  initializeAccountLogin();
  await vi.waitFor(() => expect(image()).not.toBeNull());
  image()?.dispatchEvent(new Event('error'));
  expect(image()?.hidden).toBe(true);
  expect(profile().hidden).toBe(false);
  expect(profile().querySelector('svg')).not.toBeNull();
});
