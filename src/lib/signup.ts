import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { invites, users } from "@/db/schema";

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

/** Admins (ADMIN_EMAILS, comma-separated) can always sign in, and are the only ones who can invite people. */
export function isAdmin(email: string | null | undefined, admins = process.env.ADMIN_EMAILS) {
  if (!email) return false;
  return (admins ?? "")
    .split(",")
    .map(normalizeEmail)
    .filter(Boolean)
    .includes(normalizeEmail(email));
}

/** Who gets a sign-in link: admins, people who already have an account, and people an admin invited. */
export function signInAllowed(s: { admin: boolean; hasAccount: boolean; invited: boolean }) {
  return s.admin || s.hasAccount || s.invited;
}

export async function mayGetSignInLink(email: string): Promise<boolean> {
  const e = normalizeEmail(email);
  if (isAdmin(e)) return true;
  const [[account], [invite]] = await Promise.all([
    db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, e)).limit(1),
    db.select({ email: invites.email }).from(invites).where(eq(invites.email, e)).limit(1),
  ]);
  return signInAllowed({ admin: false, hasAccount: !!account, invited: !!invite });
}
