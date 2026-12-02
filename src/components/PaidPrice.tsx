"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/kit";
import { setFlightPaid, setHotelPaid } from "@/lib/actions";

/**
 * What they actually paid for a booked flight or hotel stay. Saving marks it booked; totals and the card
 * recommendation use this instead of the searched price.
 */
export function PaidPrice({ kind, pickKey, paid, quoted }: { kind: "flight" | "hotel"; pickKey: string; paid: number | null; quoted: number | null }) {
  const [value, setValue] = useState(paid != null ? String(paid) : "");
  const [pending, start] = useTransition();
  const save = (amount: number | null) =>
    start(async () => {
      try {
        await (kind === "flight" ? setFlightPaid(pickKey, amount) : setHotelPaid(pickKey, amount));
        toast.success(amount == null ? "Back to the searched price" : "Saved what you paid");
        if (amount == null) setValue("");
      } catch {
        toast.error("That didn't save. Check the amount and try again.");
      }
    });
  const id = `paid-${kind}-${pickKey}`;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Math.round(Number(value));
        if (!value.trim() || !Number.isFinite(n) || n < 0) return toast.error("Enter what you paid, in dollars.");
        save(n);
      }}
    >
      <div className="space-y-1">
        <label htmlFor={id} className="block text-xs text-muted-foreground">
          {kind === "flight" ? "What you paid" : "What the stay cost in total"}
        </label>
        <div className="flex items-center gap-1">
          <span aria-hidden className="text-muted-foreground">
            $
          </span>
          <Input id={id} inputMode="numeric" className="w-28" placeholder={quoted != null ? String(Math.round(quoted)) : ""} value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {paid != null ? "Update" : "Save"}
      </Button>
      {paid != null && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => save(null)}>
          Clear
        </Button>
      )}
    </form>
  );
}
