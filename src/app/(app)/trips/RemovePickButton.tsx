"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clearFlight, clearHotel } from "@/lib/actions";

/** Removes a flight or hotel pick the plan no longer has a place for. */
export function RemovePickButton({ kind, pickKey }: { kind: "flight" | "hotel"; pickKey: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await (kind === "flight" ? clearFlight(pickKey) : clearHotel(pickKey));
            toast.success("Pick removed");
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      Remove
    </Button>
  );
}
