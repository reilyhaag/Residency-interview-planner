"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addPlaceProgram, createInterview } from "@/lib/actions";
import type { PlaceHit } from "@/lib/google/maps";

const isRedirect = (e: unknown) => typeof e === "object" && e !== null && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

/** Pick a date, then create the interview (it opens on its own page). */
function DateAndAdd({ getProgramId }: { getProgramId: () => Promise<string> }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <Button size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> Interview
      </Button>
    );
  return (
    <form
      className="inline-flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const fd = new FormData();
            fd.set("programId", await getProgramId());
            fd.set("date", date);
            await createInterview(fd);
          } catch (err) {
            if (isRedirect(err)) throw err;
            toast.error("That didn't save. Please try again.");
          }
        });
      }}
    >
      <label className="sr-only" htmlFor="new-date">
        Interview date
      </label>
      <input id="new-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="h-8 rounded-lg border bg-card px-2 text-sm" />
      <Button size="sm" type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Add
      </Button>
    </form>
  );
}

export function AddFromProgram({ programId }: { programId: string }) {
  return <DateAndAdd getProgramId={async () => programId} />;
}

export function AddFromPlace({ place }: { place: PlaceHit }) {
  return (
    <DateAndAdd
      getProgramId={async () => {
        const fd = new FormData();
        for (const [k, v] of Object.entries(place)) if (v != null) fd.set(k, String(v));
        return addPlaceProgram(fd);
      }}
    />
  );
}
