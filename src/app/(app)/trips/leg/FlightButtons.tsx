"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clearFlight, pickFlight, setFlightRiskAccepted, setFlightStatus } from "@/lib/actions";
import type { FlightOffer } from "@/lib/flights/types";

export function PickButton({ legKey, offer, current }: { legKey: string; offer: FlightOffer; current: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      className="rounded-full"
      variant={current ? "secondary" : "default"}
      disabled={pending || current}
      onClick={() =>
        start(async () => {
          try {
            await pickFlight(legKey, JSON.stringify(offer));
            toast.success("Flight picked", { description: "Book it on the airline's site when you're ready, then mark it booked." });
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {current ? "Picked" : "Pick"}
    </Button>
  );
}

export function PickControls({ legKey, booked }: { legKey: string; booked: boolean }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<void>, msg: string) =>
    start(async () => {
      try {
        await fn();
        toast.success(msg);
      } catch {
        toast.error("That didn't save. Please try again.");
      }
    });
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setFlightStatus(legKey, booked ? "tentative" : "booked"), booked ? "Marked not booked" : "Marked booked")}>
        {booked ? "Not booked yet" : "I booked it"}
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => clearFlight(legKey), "Pick removed")}>
        Remove pick
      </Button>
    </div>
  );
}

/** Take a flight that's too tight anyway (the warning becomes a note), or flag it again. */
export function RiskButton({ legKey, accepted }: { legKey: string; accepted: boolean }) {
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
            await setFlightRiskAccepted(legKey, !accepted);
            toast.success(accepted ? "Flagged again" : "Got it: kept as your flight, noted as tight", {
              action: { label: "Undo", onClick: () => void setFlightRiskAccepted(legKey, accepted) },
            });
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {accepted ? "Flag it again" : "I'll take the risk"}
    </Button>
  );
}
