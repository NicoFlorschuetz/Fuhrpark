// Content-Security-Policy für alle HTML-Antworten.
//
// Eigene Inline-Skripte sind über ihren SHA-256-Hash erlaubt. Die Hashes entstehen beim Ausliefern, weil
// einige Seiten erst zur Laufzeit befüllt werden. Eingeschleustes Skript (XSS), on…-Attribute und
// javascript:-Links werden so nicht ausgeführt.
//
// Cloudflare fügt nach dem Worker ein Skript zur Bot-Erkennung ein, das bei jedem Aufruf andere Werte
// enthält und deshalb keinen festen Hash hat. Dafür trägt jede Antwort eine zufällige Nonce, die Cloudflare
// an sein Skript anhängen kann; 'strict-dynamic' erlaubt die Skripte, die dieses Snippet selbst nachlädt.
//
// Solange FUHRPARK_CSP_ENFORCE nicht auf "1" steht, wird die Policy nur gemeldet (Report-Only) und blockiert
// nichts. So lässt sich im Betrieb prüfen, ob Cloudflare die Nonce übernimmt, bevor sie scharf geschaltet wird.
const hashCache = new Map();
const cacheLimit = 64;
const inlineScript = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;

function base64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function inlineScriptHashes(html) {
  const cached = hashCache.get(html);
  if (cached) return cached;
  const hashes = [];
  for (const [, attributes = '', body] of html.matchAll(inlineScript)) {
    if (/\ssrc\s*=/i.test(attributes)) continue;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
    hashes.push("'sha256-" + base64(new Uint8Array(digest)) + "'");
  }
  if (hashCache.size >= cacheLimit) hashCache.delete(hashCache.keys().next().value);
  hashCache.set(html, hashes);
  return hashes;
}

async function contentSecurityPolicy(html, nonce) {
  const hashes = await inlineScriptHashes(html);
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes, "'nonce-" + nonce + "'", "'strict-dynamic'"].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; ');
}

function cspHeaderName(env) {
  return env?.FUHRPARK_CSP_ENFORCE === '1' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
}

async function withSecurityHeaders(response, env) {
  if (!(response.headers.get('Content-Type') || '').startsWith('text/html')) return response;
  const html = await response.text();
  const nonce = base64(crypto.getRandomValues(new Uint8Array(16)));
  const headers = new Headers(response.headers);
  headers.set(cspHeaderName(env), await contentSecurityPolicy(html, nonce));
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(html, {status: response.status, statusText: response.statusText, headers});
}

export {contentSecurityPolicy, cspHeaderName, withSecurityHeaders};
