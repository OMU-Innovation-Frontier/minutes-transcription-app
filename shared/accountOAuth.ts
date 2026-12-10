export const ACCOUNT_CALLBACK_PATH = '/account-callback.html';
export const ACCOUNT_CALLBACK_SCRIPT = '/account-callback.js';
export const ACCOUNT_LOGIN_SCRIPT = '/assets/account-login.js';

export const GOOGLE_PROFILE_IMAGE_ORIGINS = [
  'https://lh3.googleusercontent.com',
  'https://lh4.googleusercontent.com',
];

export function googleProfileImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || !GOOGLE_PROFILE_IMAGE_ORIGINS.includes(url.origin)) return undefined;
  return url.href;
}

export function accountProjectOrigin(value: string): string | undefined {
  let project: URL;
  try { project = new URL(value); }
  catch { return undefined; }
  if (project.protocol !== 'https:' || project.username || project.password
    || !/^[a-z0-9-]+\.supabase\.co$/.test(project.hostname)
    || project.port || project.search || project.hash || project.pathname !== '/') return undefined;
  return project.origin;
}

export function isAccountPublishableKey(value: string): boolean {
  return /^sb_publishable_[A-Za-z0-9_-]+$/.test(value);
}
