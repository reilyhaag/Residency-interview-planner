import { redirect } from "next/navigation";
import { MailCheck } from "lucide-react";
import { currentUser } from "@/auth";
import { LoginShell } from "../shell";

export default async function SentPage() {
  if (await currentUser()) redirect("/");
  return (
    <LoginShell description="Check your email">
      <div className="space-y-2 text-center">
        <MailCheck className="mx-auto size-10 text-primary" aria-hidden />
        <p>We sent you a sign-in link. Open the email and press <span className="font-medium">Sign me in</span>.</p>
        <p className="text-sm text-muted-foreground">It can take a minute. Check spam if you don&apos;t see it.</p>
      </div>
    </LoginShell>
  );
}
