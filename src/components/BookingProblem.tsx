"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setBookingProblem } from "@/lib/actions";

/**
 * A note that something's wrong with a booking (a payment that failed, a reservation to confirm). While it's set it
 * shows here, as a banner on the Trips page and among the plan's issues, until they mark it sorted.
 */
export function BookingProblem({ kind, pickKey, problem }: { kind: "flight" | "hotel"; pickKey: string; problem: string | null }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const save = (value: string | null, msg: string) =>
    start(async () => {
      try {
        await setBookingProblem(kind, pickKey, value);
        setEditing(false);
        toast.success(msg);
      } catch {
        toast.error("That didn't save. Please try again.");
      }
    });

  if (problem && !editing)
    return (
      <div className="flex basis-full flex-wrap items-center gap-3 rounded-2xl bg-status-warning/50 p-3 text-sm text-status-warning-foreground">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-medium">Booking problem:</span> {problem}
        </span>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button size="sm" disabled={pending} onClick={() => save(null, "Marked sorted")}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Sorted
        </Button>
      </div>
    );

  if (!editing)
    return (
      <button type="button" className="text-sm text-muted-foreground underline" onClick={() => setEditing(true)}>
        Flag a problem with this booking
      </button>
    );

  return (
    <form
      className="flex basis-full flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = String(new FormData(e.currentTarget).get("problem") ?? "").trim();
        if (v) save(v, "Flagged. It shows on the Trips page until you mark it sorted.");
      }}
    >
      <Input name="problem" defaultValue={problem ?? ""} maxLength={300} required autoFocus placeholder="What's wrong, e.g. Payment failed with two cards" aria-label="What's wrong with this booking" className="min-w-0 flex-1" />
      <Button type="submit" size="sm" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Flag it
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}
