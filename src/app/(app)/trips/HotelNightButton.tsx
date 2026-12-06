"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { BedDouble, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setHotelNightBefore } from "@/lib/actions";

/** Adds (or removes) a hotel night before an interview they drive to. */
export function HotelNightButton({ interviewId, on }: { interviewId: string; on: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={on ? "ghost" : "outline"}
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await setHotelNightBefore(interviewId, !on);
            toast.success(on ? "Hotel night removed" : "Hotel night added: pick a hotel below", {
              action: { label: "Undo", onClick: () => void setHotelNightBefore(interviewId, on) },
            });
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : !on && <BedDouble aria-hidden />}
      {on ? "No hotel night" : "Add a hotel night before"}
    </Button>
  );
}
