import { googleProfileImage } from '../../shared/accountOAuth';
import { keepMeetingInvitation } from './meetingInvitation';
import { beginGoogleSignIn, createAccountClient } from './accountClient';

function updateProfileImage(button: HTMLButtonElement, metadata?: Record<string, unknown>): void {
  const url = googleProfileImage(metadata?.avatar_url) ?? googleProfileImage(metadata?.picture);
  const current = button.querySelector('img');
  if (current?.getAttribute('src') === url) return;
  current?.remove();
  if (!url) return;

  const image = document.createElement('img');
  image.className = 'account-profile-image';
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.hidden = true;
  image.addEventListener('load', () => { image.hidden = false; });
  image.addEventListener('error', () => { image.hidden = true; });
  button.append(image);
  image.src = url;
}

function takeCallback() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const error = fragment.get('account_error');
  const code = fragment.get('account_code');
  if (!fragment.has('account_code') && !fragment.has('account_error')) return null;
  fragment.delete('account_code');
  fragment.delete('account_error');
  url.hash = fragment.toString();
  window.history.replaceState(window.history.state, '', url);
  return { code, error };
}

export function initializeAccountLogin(runtimeAccount?: { origin: string; publishableKey: string }): { getAccessToken: () => Promise<string | undefined> } | undefined {
  const accessPage = document.querySelector<HTMLElement>('#access-google');
  if (accessPage) keepMeetingInvitation();
  const callback = takeCallback();
  const projectUrl = accessPage?.dataset.projectUrl ?? runtimeAccount?.origin ?? import.meta.env.VITE_ACCOUNT_SUPABASE_URL?.trim() ?? '';
  const publishableKey = accessPage?.dataset.publishableKey ?? runtimeAccount?.publishableKey ?? import.meta.env.VITE_ACCOUNT_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const entry = document.querySelector<HTMLButtonElement>('#account-entry');
  const profile = document.querySelector<HTMLButtonElement>('#account-profile');
  const email = document.querySelector<HTMLElement>('#account-email');
  const dialog = document.querySelector<HTMLDialogElement>('#account-dialog');
  const status = document.querySelector<HTMLElement>('#account-status')!;
  const message = document.querySelector<HTMLElement>('#account-message')!;
  const signIn = document.querySelector<HTMLButtonElement>('#account-sign-in')!;
  const signOut = document.querySelector<HTMLButtonElement>('#account-sign-out')!;
  const close = document.querySelector<HTMLButtonElement>('#account-close');

  const open = () => { if (dialog && !dialog.open) dialog.showModal(); };
  entry?.addEventListener('click', open);
  profile?.addEventListener('click', open);
  close?.addEventListener('click', () => dialog?.close());
  dialog?.addEventListener('close', () => {
    const trigger = profile && !profile.hidden ? profile : entry;
    if (trigger?.getClientRects().length) trigger.focus();
    else document.getElementById('sidebar-open-button')?.focus();
  });
  if (!projectUrl && !publishableKey && !callback) return;

  if (entry) entry.hidden = false;
  const config = { projectUrl, publishableKey, appOrigin: window.location.origin };
  let client: ReturnType<typeof createAccountClient>;
  try {
    client = createAccountClient(config);
  } catch {
    status.textContent = 'アカウント接続の設定を確認してください。';
    if (callback) open();
    return;
  }

  let pending = 'ログイン状態を確認しています…';
  let signedIn = false;
  let signedInEmail = '';
  let disposed = false;
  const render = () => {
    if (profile) profile.hidden = !signedIn;
    if (entry) entry.hidden = signedIn;
    if (email) {
      email.textContent = signedInEmail;
      email.hidden = !signedInEmail;
    }
    status.textContent = pending || (signedIn ? 'Googleでログインしています。' : accessPage ? '' : 'Googleアカウントでログインできます。');
    signIn.hidden = signedIn;
    signOut.hidden = !signedIn;
    signIn.disabled = signOut.disabled = Boolean(pending);
  };

  const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
    if (disposed) return;
    signedIn = Boolean(session);
    signedInEmail = session?.user.email ?? '';
    if (profile) updateProfileImage(profile, session?.user.user_metadata);
    render();
  });

  window.addEventListener('pagehide', event => {
    if (event.persisted || disposed) return;
    disposed = true;
    subscription.unsubscribe();
    void client.auth.dispose().catch(() => undefined);
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    pending = '';
    render();
  });

  signIn.addEventListener('click', async () => {
    if (pending || signedIn || disposed) return;
    pending = 'Googleに移動しています…';
    message.textContent = '';
    render();
    try {
      const target = await beginGoogleSignIn(client, config);
      if (!disposed) window.location.assign(target);
    } catch {
      if (disposed) return;
      pending = '';
      message.textContent = 'Googleログインを開始できませんでした。もう一度お試しください。';
      render();
    }
  });

  signOut.addEventListener('click', async () => {
    if (pending || !signedIn || disposed) return;
    pending = 'ログアウトしています…';
    message.textContent = '';
    render();
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch {
      if (!disposed) message.textContent = 'ログアウトできませんでした。もう一度お試しください。';
    } finally {
      if (!disposed) {
        pending = '';
        render();
        (signedIn ? signOut : signIn).focus();
      }
    }
  });

  render();
  if (callback) open();
  const ready = (async () => {
    try {
      if (callback?.code && !callback.error) {
        const { data, error } = await client.auth.exchangeCodeForSession(callback.code);
        if (error || !data.session) throw error;
      } else {
        const { error } = await client.auth.getSession();
        if (error) throw error;
        if (callback && !disposed) {
          message.textContent = callback.error === 'cancelled'
            ? 'Googleログインをキャンセルしました。'
            : 'Googleログインを完了できませんでした。もう一度お試しください。';
        }
      }
    } catch {
      if (!disposed) {
        message.textContent = callback
          ? 'Googleログインを完了できませんでした。もう一度お試しください。'
          : 'ログイン状態を確認できませんでした。ページを再読み込みしてください。';
      }
    } finally {
      if (!disposed) {
        pending = '';
        render();
      }
    }
  })();
  return { async getAccessToken() {
    await ready;
    if (disposed) return undefined;
    const { data, error } = await client.auth.getSession();
    return error ? undefined : data.session?.access_token;
  } };
}

if (document.getElementById('access-google')) initializeAccountLogin();
