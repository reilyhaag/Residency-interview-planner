"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { matchProgram, parseAgenda, type MatchableProgram } from "@/lib/agenda";
import { importAgenda } from "@/lib/actions";
import { fmtDay } from "@/lib/format";

/** Paste a list of dates and programs; see how each line matches before adding them. */
export function ImportAgenda({ programs }: { programs: MatchableProgram[] }) {
  const [text, setText] = useState("");
  const [format, setFormat] = useState<"in_person" | "virtual">("in_person");
  const [pending, start] = useTransition();
  const router = useRouter();
  const byId = useMemo(() => new Map(programs.map((p) => [p.id, p])), [programs]);
  const rows = useMemo(() => parseAgenda(text).map((r) => ({ ...r, match: r.name ? matchProgram(r.name, programs) : ({ kind: "none" } as const) })), [text, programs]);
  const dated = rows.filter((r) => r.date);

  return (
    <div className="flex flex-wrap gap-5">
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-3">
        <label htmlFor="agenda" className="text-sm font-medium">
          Paste your interview list
        </label>
        <textarea
          id="agenda"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={14}
          placeholder={"Thu, Jan 7, 2027\tHospital for Special Surgery (HSS)\nMon, Jan 11, 2027\tUniversity of Michigan\n…"}
          className="rounded-2xl border bg-muted/40 p-3 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        <fieldset className="flex flex-wrap items-center gap-4 text-sm">
          <legend className="sr-only">Format</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="fmt" checked={format === "in_person"} onChange={() => setFormat("in_person")} /> In person
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="fmt" checked={format === "virtual"} onChange={() => setFormat("virtual")} /> Virtual
          </label>
        </fieldset>
        <p className="text-sm text-muted-foreground">
          Each line becomes an interview with an interview-day event, 7:00 am – 4:00 pm. Add dinners and tours on the interview afterwards.
        </p>
      </div>

      <div className="min-w-0 flex-[999_1_28rem] rounded-2xl border">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <span className="font-medium">{dated.length} found</span>
          {dated.length > 0 && (
            <>
              <Badge variant="success">{dated.filter((r) => r.match.kind === "matched").length} matched</Badge>
              <Badge variant="warning">{dated.filter((r) => r.match.kind !== "matched").length} to check</Badge>
            </>
          )}
          <Button
            className="ml-auto"
            disabled={!dated.length || pending}
            onClick={() =>
              start(async () => {
                const fd = new FormData();
                fd.set("text", text);
                fd.set("format", format);
                try {
                  const r = await importAgenda(fd);
                  toast.success(`Added ${r.added} interview${r.added === 1 ? "" : "s"}`, {
                    description: r.needsLocation.length ? `Set a location for: ${r.needsLocation.join(", ")}` : undefined,
                  });
                  setText("");
                  router.refresh();
                } catch {
                  toast.error("That didn't save. Please try again.");
                }
              })
            }
          >
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Add {dated.length || ""} interviews
          </Button>
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-2 py-2 font-medium">You wrote</th>
                <th className="px-4 py-2 font-medium">Matched to</th>
              </tr>
            </thead>
            <tbody>
              {!rows.length && (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">
                    Paste on the left to see matches here.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.line} className="border-t align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {r.date ? fmtDay(r.date) : <span className="text-destructive">No date</span>}
                    {r.yearGuessed && <span className="block text-xs text-muted-foreground">year assumed</span>}
                  </td>
                  <td className="px-2 py-2.5 text-muted-foreground">{r.name}</td>
                  <td className="px-4 py-2.5">
                    {r.match.kind === "matched" && (
                      <>
                        {byId.get(r.match.programId)?.name}
                        <span className="block text-xs text-muted-foreground">
                          {byId.get(r.match.programId)?.city}, {byId.get(r.match.programId)?.state}
                        </span>
                      </>
                    )}
                    {r.match.kind === "choose" && (
                      <span className="text-status-warning-foreground">
                        Could be {r.match.candidates.map((c) => byId.get(c)?.name).join(" or ")}. Using the first; change it after.
                      </span>
                    )}
                    {r.match.kind === "none" && r.date && <span className="text-status-warning-foreground">Not on the list: will look it up on Google Maps</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
