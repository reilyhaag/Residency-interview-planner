/** Settings production can't run safely without. */
const REQUIRED_IN_PRODUCTION = [
  // Without it, emails (with working sign-in links) would only be printed to the server log.
  "AUTH_RESEND_KEY",
  // Without it, sign-in links are built from the request's forwarded Host header (trustHost).
  "AUTH_URL",
] as const;

/** The required production settings that are blank, or [] outside production. */
export function missingProductionEnv(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  return REQUIRED_IN_PRODUCTION.filter((k) => !env[k]?.trim());
}

/** At server start (instrumentation.ts): exit rather than run production without these settings. */
export function exitIfMissingProductionEnv() {
  const missing = missingProductionEnv(process.env);
  if (!missing.length) return;
  // Throwing only makes every request fail with a 500; exiting makes the deploy fail visibly instead.
  console.error(`Missing required production settings: ${missing.join(", ")}. Refusing to start.`);
  process.exit(1);
}
