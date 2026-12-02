"use client";

import { useRef, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/kit";
import { inviteSomeone, withdrawInvite } from "@/lib/actions";

export type PersonRow = { email: string; status: "member" | "invited"; since: string };

export function InvitePeople({ people }: { people: PersonRow[] }) {
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  return (
    <div className="space-y-4">
      <form
        ref={form}
        className="flex flex-wrap gap-2"
        action={(fd) =>
          start(async () => {
            try {
              const r = await inviteSomeone(fd);
              if (r.status === "has-account") toast.info("They already have an account.");
              else toast.success("Invite sent", { description: "They'll get an email with a sign-in button." });
              form.current?.reset();
            } catch {
              toast.error("That didn't send. Check the email and try again.");
            }
          })
        }
      >
        <label htmlFor="invite-email" className="sr-only">
          Email to invite
        </label>
        <Input id="invite-email" name="email" type="email" required placeholder="classmate@school.edu" className="max-w-sm" />
        <Button type="submit" size="lg" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Send invite
        </Button>
      </form>
      <ul className="divide-y rounded-2xl border">
        {people.map((p) => (
          <li key={p.email} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1 truncate">{p.email}</span>
            <Badge variant={p.status === "member" ? "success" : "quiet"}>{p.status === "member" ? "Signed up" : "Invited"}</Badge>
            <span className="text-muted-foreground">{p.since}</span>
            {p.status === "invited" && (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    try {
                      await withdrawInvite(p.email);
                      toast.success("Invite withdrawn");
                    } catch {
                      toast.error("That didn't work. Please try again.");
                    }
                  })
                }
              >
                Withdraw
              </Button>
            )}
          </li>
        ))}
        {!people.length && <li className="px-4 py-3 text-sm text-muted-foreground">No one invited yet.</li>}
      </ul>
    </div>
  );
}
