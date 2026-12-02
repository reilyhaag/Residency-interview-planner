import { NextResponse, type NextRequest } from "next/server";

/** Auth.js session cookie names: plain over http (local dev), __Secure- over https. */
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/** Pages anyone can open without signing in. */
const PUBLIC_PATHS = ["/login", "/signup"];

/**
 * A cheap first gate: page requests without a session cookie go to sign-in before any page code runs.
 * It only checks that a cookie exists. Pages, server actions and API routes still check the session and the
 * person's access themselves (requirePageAccess / assertAccess), so a forged cookie gets no further than before.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // Everything except API routes (they answer with their own errors; /api/auth must stay open for sign-in links),
  // Next's own assets, and files with an extension (icons, images, manifest).
  matcher: ["/((?!api/|_next/|.*\\.[^/]+$).*)"],
};
