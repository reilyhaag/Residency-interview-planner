"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setContinue } from "@/lib/actions";

/** Changes whether they stay on the road before an interview, or go home in between. */
export function GapButton({
  interviewId,
  value,
  label,
  className,
  undo,
}: {
  interviewId: string;
  value: boolean | null;
  label: string;
  className?: string;
  /** The setting before this change, so the toast can put it back. */
  undo?: boolean | null;
}) {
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
            toast.success(value === true ? "Staying on the road" : value === false ? "Going home in between" : "Back to automatic", {
              action:
                undo !== undefined
                  ? {
                      label: "Undo",
                      onClick: () =>
                        setContinue(interviewId, undo).then(
                          () => toast.success("Undone"),
                          () => toast.error("Couldn't undo. Please try again."),
                        ),
                    }
                  : undefined,
            });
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
