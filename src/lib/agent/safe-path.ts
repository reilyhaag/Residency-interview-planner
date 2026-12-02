// The helper's open_page tool only ever moves within the app. Text the model read (a web page, a hotel name) can
// carry injected instructions, so a path like "/\evil.example" (which browsers read as another host) must not
// get through. Pure, so it's tested.
const PAGES = ["/", "/interviews", "/trips", "/cards", "/programs", "/settings"];

/** The same-origin path to open, or null when it would leave the app or isn't one of its pages. */
export function safeAppPath(path: string, origin: string): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || /[\\\s\u0000-\u001f]/.test(path)) return null;
  let u: URL;
  try {
    u = new URL(path, origin);
  } catch {
    return null;
  }
  if (u.origin !== new URL(origin).origin) return null;
  if (u.pathname.startsWith("/api/")) return null;
  if (!PAGES.some((p) => u.pathname === p || (p !== "/" && u.pathname.startsWith(`${p}/`)))) return null;
  return u.pathname + u.search + u.hash;
}
