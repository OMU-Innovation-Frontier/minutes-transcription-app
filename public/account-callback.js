const callback = new URL(window.location.href);
const fragment = new URLSearchParams(callback.hash.slice(1));
const read = key => callback.searchParams.get(key) || fragment.get(key);

const code = read('code');
const error = read('error');
const errorCode = read('error_code');
const failed = error || errorCode || read('error_description') || !code;
const result = new URLSearchParams();
if (failed) {
  result.set('account_error', error === 'access_denied' || errorCode === 'access_denied' ? 'cancelled' : 'failed');
} else {
  result.set('account_code', code);
}

// A same-site navigation from this document lets the existing Strict cookie accompany the next request.
// The fragment keeps the code out of that request and the fixed destination rules out external redirects.
window.history.replaceState(window.history.state, '', callback.pathname);
window.location.replace('/#' + result);
