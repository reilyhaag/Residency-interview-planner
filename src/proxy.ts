import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";

/** Auth.js session cookie names: plain over http (local dev), __Secure- over https. */
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/** Pages anyone can open without signing in. */
const PUBLIC_PATHS = ["/login"];

/**
 * A cheap first gate: page requests without a session cookie go to sign-in before any page code runs.
 * It only checks that a cookie exists. Pages, server actions and API routes still check the session and the
 * person's access themselves (requireUser, and ownInterview for records), so a forged cookie gets no further.
 * It also sets each page's Content-Security-Policy with a per-request nonce (lib/csp.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const open = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!open && !SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.redirect(new URL("/login", request.url));
  return withCsp(request);
}

/**
 * A fresh nonce per page request. Next reads the policy from the request headers and puts the nonce on its own
 * scripts; the root layout passes it to the theme script (x-nonce).
 */
function withCsp(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV !== "production", googleMaps: !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  // Everything except API routes (they answer with their own errors; /api/auth must stay open for sign-in links),
  // Next's own assets, and files with an extension (icons, images, manifest).
  matcher: ["/((?!api/|_next/|.*\\.[^/]+$).*)"],
};
