import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { bigButtonEmail, sendEmail } from "@/lib/email";
import { allowSignInEmail, clientIp } from "@/lib/rate-limit";
import { allowSignInEmailDurable } from "@/lib/usage";
import { mayGetSignInLink } from "@/lib/signup";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: "database", maxAge: 90 * 24 * 60 * 60 },
  // Behind Railway's proxy. Sign-in links use AUTH_URL (required in production, see env-check.ts).
  trustHost: true,
  pages: { signIn: "/login", verifyRequest: "/login/sent", error: "/login" },
  providers: [
    Resend({
      apiKey: process.env.AUTH_RESEND_KEY,
      from: process.env.AUTH_EMAIL_FROM || "Interview Planner <onboarding@resend.dev>",
      maxAge: 24 * 60 * 60,
      async sendVerificationRequest({ identifier, url, request }) {
        // Held-back links still land on "Check your email", so the screen says nothing about the limit.
        if (!allowSignInEmail(identifier, request.headers)) {
          console.warn("[auth] sign-in email held back by the rate limit");
          return;
        }
        // Invite-only after the first account: same "Check your email" screen either way. Checked before the
        // durable limits, so addresses that would never get a link can't use up the day's email allowance.
        if (!(await mayGetSignInLink(identifier))) {
          console.warn("[auth] sign-in email held back: not invited");
          return;
        }
        if (!(await allowSignInEmailDurable(identifier, clientIp(request.headers)))) {
          console.warn("[auth] sign-in email held back by the hourly or daily limit");
          return;
        }
        await sendEmail({
          to: identifier,
          subject: "Your Interview Planner sign-in link",
          html: bigButtonEmail("Sign in to Interview Planner", ["Press the button below to sign in."], url, "Sign me in"),
          text: `Sign in to Interview Planner: ${url}`,
        });
      },
    }),
  ],
});

export type SignedInUser = { id: string; email: string; name?: string | null };

export async function currentUser(): Promise<SignedInUser | null> {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) return null;
  return session.user as SignedInUser;
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
