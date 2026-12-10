import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { LimitedAccess } from './limitedAccess.js';
import { AccessError } from './quotaStore.js';
import { ACCOUNT_LOGIN_SCRIPT, GOOGLE_PROFILE_IMAGE_ORIGINS } from '../../../shared/accountOAuth.js';

export function securityHeaders(response: ServerResponse, accountOrigin?: string): void {
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  // no-referrer makes native form POSTs send Origin: null, breaking strict login/logout checks.
  // Preserve same-origin form metadata while suppressing referrers to external sites.
  response.setHeader('referrer-policy', 'same-origin');
  response.setHeader('x-frame-options', 'DENY');
  const accountImages = accountOrigin ? ' ' + GOOGLE_PROFILE_IMAGE_ORIGINS.join(' ') : '';
  response.setHeader('content-security-policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:${accountImages}; font-src 'self' data:; connect-src 'self'${accountOrigin ? ' ' + accountOrigin : ''}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
}

interface AccessAccountSettings {
  origin: string;
  publishableKey: string;
}

export function loginPage(response: ServerResponse, status = 200, account?: AccessAccountSettings): void {
  const message = status === 401 ? '合言葉を確認してください。' : status === 429 ? '時間をおいてから再試行してください。' : '';
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  // Both values have passed the account settings allowlist before reaching this page.
  const google = account ? `
    <section id="access-google" aria-labelledby="google-title" data-project-url="${account.origin}" data-publishable-key="${account.publishableKey}">
      <h2 id="google-title">Google アカウント</h2>
      <p>Googleでログインした後も、入室には合言葉が必要です。</p>
      <p id="account-status" role="status"></p>
      <p id="account-message" role="alert"></p>
      <button id="account-sign-in" class="google-button" type="button" disabled>Googleでログイン</button>
      <button id="account-sign-out" class="google-button" type="button" hidden>Googleからログアウト</button>
    </section>
    <script type="module" src="${ACCOUNT_LOGIN_SCRIPT}"></script>` : '';
  response.end(`<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Minutesへの入室</title>
  <style>
    :root{--ink:#172033;--muted:#495773;--surface:#fff;--page:#f4f6fa;--line:#cbd2de;--accent:#145dce;--hover:#edf4ff;--alert:#952c25}
    *{box-sizing:border-box}
    body{margin:0;background:var(--page);color:var(--ink);font:1rem/1.6 system-ui,sans-serif}
    main{width:min(29rem,calc(100% - 2rem));margin:clamp(1rem,9vh,5rem) auto;padding:clamp(1rem,5vw,2rem);border:1px solid var(--line);border-radius:1rem;background:var(--surface)}
    h1,h2,p{margin:0}h1{margin-block-end:1.25rem;font-size:1.6rem}h2{font-size:1rem}
    p{margin-block:.45rem;color:var(--muted)}p:empty{display:none}p[role="alert"]{color:var(--alert)}
    section{margin-block-end:1.25rem;padding-block-end:1.25rem;border-block-end:1px solid var(--line)}
    form{display:grid;gap:.65rem}label{font-weight:650}
    input,button{width:100%;min-height:48px;padding:.65rem .85rem;border-radius:.65rem;font:inherit}
    input{border:1px solid var(--muted);background:var(--surface);color:var(--ink)}
    button{border:1px solid transparent;background:var(--accent);color:var(--surface);font-weight:650;cursor:pointer}
    button:disabled{opacity:.65;cursor:default}
    .google-button{margin-block-start:.5rem;border-color:var(--muted);background:var(--surface);color:var(--ink)}
    .google-button:hover:not(:disabled){background:var(--hover)}
    :focus-visible{outline:3px solid var(--accent);outline-offset:3px}
  </style>
</head>
<body>
  <main>
    <h1>Minutesへの入室</h1>
    ${google}
    <form method="post" action="/auth/login">
      <label for="passphrase">サークルの合言葉</label>
      <p id="passphrase-error" role="alert">${message}</p>
      <input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required maxlength="256" aria-describedby="passphrase-error">
      <button type="submit">入室する</button>
    </form>
  </main>
</body>
</html>`);
}

export async function handleLogin(request: IncomingMessage, response: ServerResponse, gate: LimitedAccess, clientAddress?: string, account?: AccessAccountSettings): Promise<void> {
  gate.assertOrigin(request);
  if (!request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) throw new AccessError(400, 'invalid_request', '入力形式を確認してください。');
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.byteLength;
    if (length > 2048) throw new AccessError(413, 'invalid_request', '入力が大きすぎます。');
    chunks.push(bytes);
  }
  const fields = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  const password = fields.get('passphrase');
  if (fields.size !== 1 || !password || password.length > 256) throw new AccessError(400, 'invalid_request', '合言葉を確認してください。');
  try { await gate.login(request, response, password, clientAddress); }
  catch (error) {
    if (error instanceof AccessError && [401, 429].includes(error.status)) { loginPage(response, error.status, account); return; }
    throw error;
  }
  response.writeHead(303, { location: '/' });
  response.end();
}

export async function serveApp(request: IncomingMessage, response: ServerResponse, directory: string, pathname: string): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(404); response.end(); return; }
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff' };
  try {
    const root = await realpath(resolve(directory));
    const decoded = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    if (decoded.includes('\\') || decoded.split('/').some(part => part.startsWith('.'))) throw new Error();
    const target = await realpath(resolve(root, '.' + decoded));
    if (!target.startsWith(root + sep) || !types[extname(target)]) throw new Error();
    const info = await stat(target);
    if (!info.isFile()) throw new Error();
    response.writeHead(200, { 'content-type': types[extname(target)]!, 'content-length': info.size });
    if (request.method === 'HEAD') { response.end(); return; }
    const stream = createReadStream(target);
    stream.on('error', () => response.destroy());
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  } catch { if (!response.headersSent) { response.writeHead(404); response.end(); } }
}
