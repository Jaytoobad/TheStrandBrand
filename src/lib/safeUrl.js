// Courier tracking links are typed by an admin, so they are treated as
// untrusted input on the customer-facing pages. Anything that is not a plain
// http(s) URL — a javascript:, data: or vbscript: link, for example — is
// dropped instead of rendered.
export function safeExternalUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === 'https:' || protocol === 'http:' ? value.trim() : null;
  } catch {
    return null;
  }
}

// A "come back to where you were" path. Only a plain path on this site is
// allowed: it has to start with a single slash, carry no scheme and no
// authority, and contain no backslash or control character.
//
// This is what stops an attacker building a link like
// /login?next=//evil.example or /login?next=/\evil.example, which a browser
// would treat as a different site. A full URL (https://evil.example) and a
// scheme (javascript:alert(1)) are rejected too, because neither starts with
// a slash.
export function safeInternalPath(value, fallback = '/') {
  if (typeof value !== 'string') return fallback;
  const path = value.trim();
  if (!path) return fallback;
  if (!path.startsWith('/')) return fallback;      // no scheme, no absolute URL
  if (path.startsWith('//')) return fallback;      // no authority (//evil.example)
  if (path.includes('\\')) return fallback;         // /\evil.example and friends
  if (/[\s\u0000-\u001f\u007f]/.test(path)) return fallback;
  return path;
}

// Where the login page should send someone once they are signed in.
//
// Two ways in, both checked: an explicit ?next= on the URL, and the
// location.state.from that ProtectedRoute puts there when it bounces a
// signed-out visitor to /login. The first one wins if it is a usable internal
// path; otherwise the second; otherwise the account page.
export function resolveLoginDestination(search, state, fallback = '/account') {
  const fromQuery = typeof search === 'string' ? new URLSearchParams(search).get('next') : null;
  const fromState = state?.from;
  const fromStatePath = fromState?.pathname
    ? `${fromState.pathname}${fromState.search || ''}${fromState.hash || ''}`
    : null;
  return safeInternalPath(fromQuery, null)
    || safeInternalPath(fromStatePath, null)
    || fallback;
}

// Mirrors safePaystackUrl in supabase/functions/initialize-payment. The browser
// is about to be navigated to this URL, so it is checked again on this side
// before the customer leaves the store — if the response is missing, malformed
// or points anywhere but Paystack, checkout fails loudly and the cart is left
// intact instead of the page navigating somewhere unexpected.
export function isPaystackCheckoutUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const { protocol, hostname } = new URL(value.trim());
    return protocol === 'https:' && /(^|\.)paystack\.com$/.test(hostname);
  } catch {
    return false;
  }
}
