"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { MatchableProgram } from "@/lib/agenda";
import { importAgendaRows, previewAgenda, type PreviewRow } from "@/lib/actions";
import { fmtDay, fmtTime } from "@/lib/format";

const GOOGLE = "__google__";

/** Paste any schedule (a spreadsheet, an email); review what was read; add the interviews. */
export function ImportAgenda({ programs }: { programs: MatchableProgram[] }) {
  const [text, setText] = useState("");
  const [format, setFormat] = useState<"in_person" | "virtual">("in_person");
  const [rows, setRows] = useState<(PreviewRow & { include: boolean })[] | null>(null);
  const [readBy, setReadBy] = useState<"claude" | "rules" | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const router = useRouter();
  const byId = new Map(programs.map((p) => [p.id, p]));
  const chosen = rows?.filter((r) => r.include) ?? [];

  const read = () =>
    startReading(async () => {
      try {
        const r = await previewAgenda(text);
        setRows(r.rows.map((x) => ({ ...x, include: true })));
        setReadBy(r.readBy);
        if (!r.rows.length) toast.info("No dated interviews found. Each interview needs a date.");
      } catch {
        toast.error("Couldn't read that. Please try again.");
      }
    });

  const save = () =>
    startSaving(async () => {
      try {
        const r = await importAgendaRows(
          chosen.map(({ item, programId }) => ({ item, programId })),
          format,
        );
        toast.success(`Added ${r.added} interview${r.added === 1 ? "" : "s"}`, {
          description: r.needsLocation.length ? `Set a location for: ${r.needsLocation.join(", ")}` : undefined,
        });
        setText("");
        setRows(null);
        router.refresh();
      } catch {
        toast.error("That didn't save. Please try again.");
      }
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3">
        <label htmlFor="agenda" className="text-sm font-medium">
          Paste your schedule
        </label>
        <textarea
          id="agenda"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setRows(null);
          }}
          rows={rows ? 5 : 12}
          placeholder={"Paste a spreadsheet, an email or a list. Dates, times, addresses, programs and socials are all picked up, e.g.\nThu, Jan 7, 2027\t6:30AM EST\t535 E 70th Street, New York, NY\tHospital for Special Surgery\tWednesday, January 6, 6:00PM"}
          className="rounded-2xl border bg-muted/40 p-3 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        <div className="flex flex-wrap items-center gap-4">
          <Button onClick={read} disabled={!text.trim() || reading}>
            {reading ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            {reading ? "Reading…" : "Read schedule"}
          </Button>
          <fieldset className="flex flex-wrap items-center gap-4 text-sm">
            <legend className="sr-only">Interview format</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="fmt" checked={format === "in_person"} onChange={() => setFormat("in_person")} /> Interviews in person
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="fmt" checked={format === "virtual"} onChange={() => setFormat("virtual")} /> Virtual
            </label>
          </fieldset>
        </div>
      </div>

      {rows && (
        <div className="rounded-2xl border">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
            <span className="font-medium">{rows.length} found</span>
            {readBy && <Badge variant="quiet">{readBy === "claude" ? "Read by Claude" : "Read by the built-in parser"}</Badge>}
            <span className="text-sm text-muted-foreground">Check each row, fix any program, then add.</span>
            <Button className="ml-auto" onClick={save} disabled={!chosen.length || saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              Add {chosen.length} interview{chosen.length === 1 ? "" : "s"}
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-muted text-left text-muted-foreground">
                <tr>
                  <th className="w-10 px-4 py-2 font-medium">
                    <span className="sr-only">Include</span>
                  </th>
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Program</th>
                  <th className="px-2 py-2 font-medium">Time</th>
                  <th className="px-2 py-2 font-medium">Where</th>
                  <th className="px-4 py-2 font-medium">Other events</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const it = r.item;
                  const set = (patch: Partial<PreviewRow & { include: boolean }>) => setRows(rows.map((x, k) => (k === i ? { ...x, ...patch } : x)));
                  return (
                    <tr key={i} className="border-t align-top">
                      <td className="px-4 py-2.5">
                        <input type="checkbox" checked={r.include} onChange={(e) => set({ include: e.target.checked })} aria-label={`Include ${it.programText}`} />
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        {it.date ? fmtDay(it.date) : "—"}
                        {it.yearGuessed && <span className="block text-xs text-muted-foreground">year assumed</span>}
                      </td>
                      <td className="px-2 py-2.5">
                        <label className="sr-only" htmlFor={`prog-${i}`}>
                          Program for {it.programText}
                        </label>
                        <select
                          id={`prog-${i}`}
                          value={r.programId ?? GOOGLE}
                          onChange={(e) => set({ programId: e.target.value === GOOGLE ? null : e.target.value })}
                          className="h-8 w-full max-w-64 rounded-lg border bg-card px-2"
                        >
                          <option value={GOOGLE}>Not on the list: find &ldquo;{it.programText.slice(0, 40)}&rdquo;</option>
                          {[...new Set([r.programId, ...r.candidates].filter(Boolean) as string[])].map((id) => (
                            <option key={`top-${id}`} value={id}>
                              {byId.get(id)?.name}
                            </option>
                          ))}
                          <option disabled>──────────</option>
                          {programs.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {p.city}
                            </option>
                          ))}
                        </select>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          You wrote: {it.programText || "—"}
                          {r.match === "choose" && " · could be more than one, check it"}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        {it.startTime ? `${fmtTime(it.startTime)}${it.endTime ? ` – ${fmtTime(it.endTime)}` : ""}` : <span className="text-muted-foreground">TBD</span>}
                        {it.timeZone && <span className="block text-xs text-muted-foreground">{it.timeZone}</span>}
                      </td>
                      <td className="max-w-64 px-2 py-2.5">{it.address ?? <span className="text-muted-foreground">Program&apos;s hospital</span>}</td>
                      <td className="px-4 py-2.5">
                        {it.events.map((e, k) => (
                          <span key={k} className="block">
                            {e.title} · {fmtDay(e.date)}
                            {e.startTime ? ` ${fmtTime(e.startTime)}` : ""}
                            {!e.inPerson && <span className="text-muted-foreground"> (virtual)</span>}
                          </span>
                        ))}
                        {it.notes
                          .filter((n) => !n.startsWith("Social:"))
                          .map((n, k) => (
                            <span key={`n${k}`} className="block text-xs text-muted-foreground">
                              {n}
                            </span>
                          ))}
                        {!it.events.length && !it.notes.length && <span className="text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
