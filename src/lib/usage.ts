import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Daily caps on paid services, counted in Postgres so they hold across restarts and instances. Each person has
 * their own allowance; SerpApi and Google also have an app-wide one, so one account (or a stuck client) can't
 * use up the month's searches for everyone. Override the app-wide caps with SERPAPI_DAILY_CAP / GOOGLE_DAILY_CAP.
 */
export type UsageKind = "serpapi" | "google" | "agent_run" | "claude_agenda" | "signin_email";

export const PER_USER_DAILY: Record<Exclude<UsageKind, "signin_email">, number> = {
  serpapi: 80, // uncached flight and hotel searches
  google: 400, // uncached Routes, Geocoding and Places calls
  agent_run: 60, // helper messages
  claude_agenda: 25, // pasted schedules read by Claude
};

const envCap = (name: string, dflt: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};
export const APP_DAILY = {
  serpapi: () => envCap("SERPAPI_DAILY_CAP", 300),
  google: () => envCap("GOOGLE_DAILY_CAP", 3000),
};

export class UsageLimitError extends Error {
  constructor(readonly kind: UsageKind) {
    super(`Daily limit reached for ${kind}`);
    this.name = "UsageLimitError";
  }
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Counts one use of `kind` against `key` in `bucket` (a day, or an hour) if it's under `limit`. Returns false,
 * counting nothing, when it's at the limit. Atomic: the check and the increment are one statement.
 */
export async function take(key: string, kind: UsageKind, limit: number, bucket = today()): Promise<boolean> {
  const rows = await db.execute(sql`
    insert into usage_counters (key, bucket, kind, count) values (${key}, ${bucket}, ${kind}, 1)
    on conflict (key, bucket, kind) do update set count = usage_counters.count + 1
    where usage_counters.count < ${limit}
    returning count`);
  return (rows as unknown as unknown[]).length > 0;
}

/** Throws UsageLimitError when this person, or the whole app, has used up today's allowance of `kind`. */
export async function spend(userId: string | null | undefined, kind: Exclude<UsageKind, "signin_email">) {
  if (userId && !(await take(`user:${userId}`, kind, PER_USER_DAILY[kind]))) throw new UsageLimitError(kind);
  if ((kind === "serpapi" || kind === "google") && !(await take("app", kind, APP_DAILY[kind]()))) throw new UsageLimitError(kind);
}


/**
 * Sign-in emails, on top of the in-memory one-a-minute gate: a few an hour and a day per address and per IP
 * (enough for a shared hospital network), and an app-wide daily cap under the email provider's quota
 * (SIGNIN_EMAIL_DAILY_CAP, default 90 for Resend's free 100 a day).
 */
export async function allowSignInEmailDurable(email: string, ip: string) {
  const hour = new Date().toISOString().slice(0, 13);
  const address = `email:${email.toLowerCase()}`;
  return (
    (await take(address, "signin_email", 3, hour)) &&
    (await take(address, "signin_email", 10)) &&
    (await take(`ip:${ip}`, "signin_email", 30, hour)) &&
    (await take("app", "signin_email", envCap("SIGNIN_EMAIL_DAILY_CAP", 90)))
  );
}
