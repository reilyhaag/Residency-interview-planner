"use client";

import { useActionState, useState, useTransition } from "react";
import { CarFront, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removeRental, saveRental } from "@/lib/actions";
import { fmtDay, money } from "@/lib/format";
import type { RentalCar } from "@/db/schema";

type Defaults = { pickup: string; pickupDate: string; dropoff: string; dropoffDate: string };

/**
 * A trip's rental car: the one they booked, or a prompt to compare (Kayak, dates and airports filled in) and add it.
 * No rental search is connected, so prices are what they enter.
 */
export function RentalCard({ interviewId, rental, defaults, compareUrl, needed }: { interviewId: string; rental: RentalCar | null; defaults: Defaults; compareUrl: string | null; needed: boolean }) {
  const [editing, setEditing] = useState(false);
  const [state, action, saving] = useActionState(async (prev: unknown, fd: FormData) => {
    const r = await saveRental(prev, fd);
    if (r.ok) {
      setEditing(false);
      toast.success("Rental saved");
    }
    return r;
  }, null);
  const [removing, startRemove] = useTransition();
  const r = rental;
  const v = r ?? { ...defaults, company: "", price: null, status: "tentative", confirmation: null };

  if (r && !editing)
    return (
      <div className="flex flex-wrap items-center gap-3 border-t px-6 py-3 text-sm">
        <CarFront className="size-4 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{r.company} rental</span>
          <span className="text-muted-foreground">
            {" "}
            · {r.pickup} {fmtDay(r.pickupDate)} → {r.dropoff} {fmtDay(r.dropoffDate)}
            {r.confirmation && ` · #${r.confirmation}`}
          </span>
        </span>
        <Badge variant={r.status === "booked" ? "success" : "info"}>{r.status === "booked" ? "Booked" : "Planned"}</Badge>
        {r.price != null && <span className="text-lg font-light tabular-nums">{money(r.price)}</span>}
        <Button size="sm" variant="outline" className="rounded-full" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={removing}
          onClick={() =>
            startRemove(async () => {
              try {
                await removeRental(r.interviewId);
                toast.success("Rental removed");
              } catch {
                toast.error("That didn't save. Please try again.");
              }
            })
          }
        >
          Remove
        </Button>
      </div>
    );

  return (
    <details className="group border-t px-6 py-3 text-sm" open={editing || undefined}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
        <CarFront className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">
          <span className="font-medium">{r ? "Edit rental car" : needed ? "Rental car" : "Need a car?"}</span>
          <span className="text-muted-foreground">
            {" "}
            · {defaults.pickup} {fmtDay(defaults.pickupDate)} → {defaults.dropoff} {fmtDay(defaults.dropoffDate)}
            {needed && !r ? " · you're driving between interviews with no car" : ""}
          </span>
        </span>
        {compareUrl && (
          <a href={compareUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-chart-1 hover:underline" onClick={(e) => e.stopPropagation()}>
            Compare on Kayak <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
        <span className="text-muted-foreground underline group-open:hidden">{r ? "Edit" : "Add"}</span>
      </summary>
      <form action={action} className="mt-3 grid gap-2 sm:grid-cols-4">
        <input type="hidden" name="interviewId" value={r?.interviewId ?? interviewId} />
        <Input name="company" defaultValue={v.company} placeholder="Company, e.g. Enterprise" aria-label="Company" required className="sm:col-span-2" />
        <Input name="price" defaultValue={v.price ?? ""} inputMode="numeric" placeholder="Total $" aria-label="Total price" />
        <select name="status" defaultValue={v.status} aria-label="Status" className="h-9 rounded-md border bg-transparent px-2">
          <option value="tentative">Planned</option>
          <option value="booked">Booked</option>
        </select>
        <Input name="pickup" defaultValue={v.pickup} placeholder="Pick up at" aria-label="Pick up at" required />
        <Input name="pickupDate" type="date" defaultValue={v.pickupDate} aria-label="Pickup date" required />
        <Input name="dropoff" defaultValue={v.dropoff} placeholder="Return at" aria-label="Return at" />
        <Input name="dropoffDate" type="date" defaultValue={v.dropoffDate} aria-label="Return date" required />
        <Input name="confirmation" defaultValue={v.confirmation ?? ""} placeholder="Confirmation # (optional)" aria-label="Confirmation number" className="sm:col-span-2" />
        <div className="flex items-center gap-2 sm:col-span-2">
          <Button type="submit" size="sm" disabled={saving} className="rounded-full">
            {saving && <Loader2 className="animate-spin" aria-hidden />} Save rental
          </Button>
          {editing && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
          {state && !state.ok && <span className="text-destructive">{state.error}</span>}
        </div>
      </form>
    </details>
  );
}
