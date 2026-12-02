// The page Content-Security-Policy, built per request with a nonce (src/proxy.ts). Pure, so it's tested.
//
// Scripts run only when they carry this request's nonce, or are loaded by one that does ('strict-dynamic'), so
// injected markup (a model's text, a hotel name) can't run code. Google's Maps JavaScript API needs
// 'unsafe-eval' and blob: workers; it's allowed only when that API is configured, and in development.

export function buildCsp(nonce: string, opts: { dev: boolean; googleMaps: boolean }) {
  const evalOk = opts.dev || opts.googleMaps;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https:${evalOk ? " 'unsafe-eval'" : ""}`,
    // Next, Leaflet and Google Maps set inline styles.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Map tiles and Google Maps data; the app's own API otherwise.
    `connect-src 'self' https:${opts.dev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}
