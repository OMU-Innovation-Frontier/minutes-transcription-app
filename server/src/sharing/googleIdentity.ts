import { accountProjectOrigin, isAccountPublishableKey } from '../../../shared/accountOAuth.js';
import type { ShareIdentity } from './meetingShare.js';

export async function verifyGoogleShareIdentity(
  request: Request, project: string, publishableKey: string, send: typeof fetch = fetch,
): Promise<ShareIdentity | null> {
  const origin = accountProjectOrigin(project.trim());
  const apiKey = publishableKey.trim();
  const authorization = request.headers.get('authorization') ?? '';
  if (!origin || !isAccountPublishableKey(apiKey) || authorization.length > 8192
    || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(authorization)) return null;
  const result = await send(new URL('/auth/v1/user', origin), {
    headers: { apikey: apiKey, authorization },
    // Workers only supports follow/manual. Do not let auth headers follow redirects.
    redirect: 'manual', signal: AbortSignal.timeout(5000),
  });
  if (result.status === 401 || result.status === 403) return null;
  if (result.status >= 300 && result.status < 400) throw new Error('Unexpected account verification redirect');
  if (!result.ok) throw new Error('Account verification unavailable');
  const user = await result.json() as {
    id?: unknown; email?: unknown; email_confirmed_at?: unknown;
    identities?: { provider?: unknown; identity_data?: { email?: unknown; email_verified?: unknown } }[];
  } | null;
  if (!user || typeof user.id !== 'string' || !user.id || typeof user.email !== 'string'
    || typeof user.email_confirmed_at !== 'string' || !user.email_confirmed_at || !Array.isArray(user.identities)) return null;
  const email = user.email.toLowerCase();
  if (!user.identities.some(identity => identity?.provider === 'google'
    && identity.identity_data?.email_verified === true
    && typeof identity.identity_data.email === 'string' && identity.identity_data.email.toLowerCase() === email)) return null;
  return { id: user.id, email };
}
