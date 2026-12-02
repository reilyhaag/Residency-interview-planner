import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { currentUser, signIn } from "@/auth";
import { Field, Input } from "@/components/kit";
import { SubmitButton } from "@/components/form-bits";
import { LoginShell } from "./shell";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; email?: string }> }) {
  if (await currentUser()) redirect("/");
  const { error, email: invited } = await searchParams;

  async function send(formData: FormData) {
    "use server";
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    try {
      await signIn("resend", { email, redirectTo: "/" });
    } catch (e) {
      if (e instanceof AuthError) redirect("/login?error=1");
      throw e;
    }
  }

  return (
    <LoginShell description="Plan travel for interview season. Sign in with your email, no password needed. Invite only.">
      <form action={send} className="space-y-4">
        <Field label="Email">
          <Input name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email" placeholder="you@example.com" defaultValue={invited} />
        </Field>
        {error && (
          <p role="alert" className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
            We couldn&apos;t send a sign-in link to that email. Check it and try again.
          </p>
        )}
        <SubmitButton size="lg" className="w-full" pendingLabel="Sending…">
          Email me a sign-in link
        </SubmitButton>
      </form>
    </LoginShell>
  );
}
