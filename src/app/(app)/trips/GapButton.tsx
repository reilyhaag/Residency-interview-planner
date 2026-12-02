"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setContinue } from "@/lib/actions";

/** Changes whether they stay on the road before an interview, or go home in between. */
export function GapButton({ interviewId, value, label, className }: { interviewId: string; value: boolean | null; label: string; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      className={className}
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await setContinue(interviewId, value);
            toast.success("Trips updated");
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {label}
    </Button>
  );
}
