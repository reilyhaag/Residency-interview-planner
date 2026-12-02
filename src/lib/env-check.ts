/** Settings production can't run safely without. */
const REQUIRED_IN_PRODUCTION = [
  // Without it, emails (with working sign-in links) would only be printed to the server log.
  "AUTH_RESEND_KEY",
  // Without it, sign-in links are built from the request's forwarded Host header (trustHost).
  "AUTH_URL",
  // Without it, Auth.js fails every request while the healthcheck (which only pings Postgres) still passes.
  "AUTH_SECRET",
  "DATABASE_URL",
] as const;

/** The required production settings that are blank, or [] outside production. */
export function missingProductionEnv(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  return REQUIRED_IN_PRODUCTION.filter((k) => !env[k]?.trim());
}

/** At server start (instrumentation.ts): exit rather than run production without these settings. */
export function exitIfMissingProductionEnv() {
  for (const w of productionWarnings(process.env)) console.warn(`[env] ${w}`);
  const missing = missingProductionEnv(process.env);
  if (!missing.length) return;
  // Throwing only makes every request fail with a 500; exiting makes the deploy fail visibly instead.
  console.error(`Missing required production settings: ${missing.join(", ")}. Refusing to start.`);
  process.exit(1);
}

/** Settings that aren't fatal but leave the app hard to use, as warnings for the log. */
export function productionWarnings(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  const out: string[] = [];
  if (!env.ADMIN_EMAILS?.trim()) out.push("ADMIN_EMAILS is empty: on a fresh database nobody can sign in or invite anyone.");
  return out;
}
