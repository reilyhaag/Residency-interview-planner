"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/kit";
import { addBookedFlight } from "@/lib/actions";

/** For a flight they booked that the search didn't show: enter it and it becomes this leg's booked pick. */
export function BookedFlightForm({ legKey, from, to, date }: { legKey: string; from: string; to: string; date: string }) {
  const [pending, start] = useTransition();
  const field = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <label htmlFor={`bf-${name}`} className="block text-xs text-muted-foreground">
        {label}
      </label>
      <Input id={`bf-${name}`} name={name} required {...props} />
    </div>
  );
  return (
    <details className="rounded-2xl border bg-card p-4 open:pb-5">
      <summary className="cursor-pointer text-sm font-medium">Booked a flight that isn&apos;t listed? Enter it</summary>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-4"
        action={(fd) =>
          start(async () => {
            try {
              await addBookedFlight(legKey, fd);
              toast.success("Flight saved as booked");
            } catch {
              toast.error("Check the fields: airline code like DL, airports like LAX, times like 07:30.");
            }
          })
        }
      >
        {field("airline", "Airline code", { placeholder: "DL", maxLength: 2, className: "uppercase" })}
        {field("flightNumbers", "Flight number(s)", { placeholder: "1838, 2669", required: false })}
        {field("via", "Connects at (optional)", { placeholder: "DFW", required: false, className: "uppercase" })}
        {field("from", "From", { defaultValue: from, maxLength: 3, className: "uppercase" })}
        {field("to", "To", { defaultValue: to, maxLength: 3, className: "uppercase" })}
        {field("date", "Date", { type: "date", defaultValue: date })}
        {field("depart", "Departs (local)", { type: "time" })}
        {field("arrive", "Arrives (local)", { type: "time" })}
        {field("price", "What you paid ($)", { inputMode: "numeric", placeholder: "320" })}
        <div className="sm:col-span-3 self-end">
          <Button type="submit" size="sm" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Save as booked
          </Button>
        </div>
      </form>
    </details>
  );
}
