const INVITE_FIELD = 'meeting-invite';
const INVITE_SLOT = 'minutes-pending-meeting-invitation';
const INVITE_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export function keepMeetingInvitation(): string | undefined {
  const current = new URL(window.location.href);
  const fragment = new URLSearchParams(current.hash.slice(1));
  const fromUrl = fragment.get(INVITE_FIELD);
  if (fromUrl !== null) {
    fragment.delete(INVITE_FIELD);
    current.hash = fragment.toString();
    window.history.replaceState(window.history.state, '', current);
  }
  try {
    if (fromUrl !== null) {
      window.sessionStorage.removeItem(INVITE_SLOT);
      if (INVITE_PATTERN.test(fromUrl)) window.sessionStorage.setItem(INVITE_SLOT, fromUrl);
    }
    const stored = window.sessionStorage.getItem(INVITE_SLOT);
    if (stored && INVITE_PATTERN.test(stored)) return stored;
  } catch { /* private storage is optional when no redirect is needed */ }
  return fromUrl && INVITE_PATTERN.test(fromUrl) ? fromUrl : undefined;
}

export function forgetMeetingInvitation(): void {
  try { window.sessionStorage.removeItem(INVITE_SLOT); } catch { /* optional */ }
}

export function invitationUrl(invitation: string): string {
  const url = new URL('/', window.location.origin);
  url.hash = new URLSearchParams({ [INVITE_FIELD]: invitation }).toString();
  return url.href;
}
