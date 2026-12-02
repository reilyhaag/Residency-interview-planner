import type { Instrumentation } from "next";

/** Runs once when the server starts: refuse to boot a production server that's missing auth settings. */
export async function register() {
  // Not during `next build` (the build may not have runtime secrets), and only in the Node runtime.
  if (process.env.NEXT_PHASE === "phase-production-build" || process.env.NEXT_RUNTIME !== "nodejs") return;
  (await import("@/lib/env-check")).exitIfMissingProductionEnv();
}

/**
 * Logs every uncaught server error (pages, route handlers, server actions, proxy) as one JSON line, so Railway's
 * log view shows what failed and where. The digest matches the reference shown on the error page.
 * Request bodies, headers and query strings are left out: they can carry personal details or session cookies.
 * An error tracker such as Sentry would hook in here too (see docs/operations.md).
 */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(
    JSON.stringify({
      level: "error",
      msg: "request failed",
      time: new Date().toISOString(),
      digest: (err as { digest?: string }).digest,
      method: request.method,
      path: request.path.split("?")[0],
      route: context.routePath,
      routeType: context.routeType,
      error: { name: e.name, message: e.message, stack: e.stack },
    }),
  );
};
