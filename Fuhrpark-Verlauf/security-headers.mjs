// Content-Security-Policy für alle HTML-Antworten.
// Inline-Skripte sind nur mit ihrem SHA-256-Hash erlaubt. Die Hashes entstehen beim Ausliefern, weil
// einige Seiten erst zur Laufzeit befüllt werden. Eingeschleustes Skript (XSS) wird so nicht ausgeführt,
// auch keine on…-Attribute oder javascript:-Links.
const policyCache = new Map();
const cacheLimit = 64;
const inlineScript = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;

async function sha256Base64(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function contentSecurityPolicy(html) {
  const cached = policyCache.get(html);
  if (cached) return cached;
  const hashes = [];
  for (const [, attributes = '', body] of html.matchAll(inlineScript)) {
    if (/\ssrc\s*=/i.test(attributes)) continue;
    hashes.push("'sha256-" + await sha256Base64(body) + "'");
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self' " + hashes.join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; ');
  if (policyCache.size >= cacheLimit) policyCache.delete(policyCache.keys().next().value);
  policyCache.set(html, policy);
  return policy;
}

async function withSecurityHeaders(response) {
  if (!(response.headers.get('Content-Type') || '').startsWith('text/html')) return response;
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', await contentSecurityPolicy(html));
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(html, {status: response.status, statusText: response.statusText, headers});
}

export {contentSecurityPolicy, withSecurityHeaders};
