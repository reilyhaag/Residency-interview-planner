"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { moveFlightPick } from "@/lib/actions";

/** Puts a flight saved under an old leg onto the current leg it belongs to (or drops the copy if it's already there). */
export function MovePickButton({ fromKey, toKey, label, duplicate }: { fromKey: string; toKey: string; label: string; duplicate: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await moveFlightPick(fromKey, toKey);
            toast.success(duplicate ? "Extra copy removed" : `Moved to ${label}`);
          } catch (e) {
            toast.error(e instanceof Error && e.message ? e.message : "That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {duplicate ? "Remove extra copy" : `Move to ${label}`}
    </Button>
  );
}
