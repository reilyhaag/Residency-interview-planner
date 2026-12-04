"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { HotelOption } from "@/lib/hotel-types";
import { agentAddEvents, agentAddInterviews, agentApplyTripPlan, agentSetHomeBase, agentUpdateInterview, interviewNames, pickHotel, checkFlightOffers, checkHotelOffer } from "@/lib/actions";
import { sendHelperFeedback } from "@/lib/feedback-actions";
import type { confirmFeedbackSchema, proposeEventsSchema, proposeHomeBaseSchema, proposeHotelSchema, proposeInterviewsSchema, proposeInterviewUpdateSchema, proposeTripPlanSchema } from "@/lib/agent/frontend-tools";
import { EVENT_LABEL, fmtDay, fmtTime, money } from "@/lib/format";
import { usePendingAnswer } from "./pending-answer";

type Status = "inProgress" | "executing" | "complete";
type CardProps<T> = { args: Partial<T>; status: Status; respond?: (r: unknown) => Promise<void>; result?: string };

/**
 * The real names of the person's interviews, from the server. Cards title themselves with these rather than the
 * label the model wrote, so a card can't say "Update HSS" while pointing at another interview. undefined while
 * loading; an id that isn't theirs has no name, and its card can't be applied.
 */
let namesPromise: Promise<Record<string, string>> | null = null;
function useInterviewNames() {
  const [names, setNames] = useState<Record<string, string>>();
  useEffect(() => {
    namesPromise ??= interviewNames().finally(() => setTimeout(() => (namesPromise = null), 5000));
    let live = true;
    namesPromise.then((n) => live && setNames(n)).catch(() => live && setNames({}));
    return () => {
      live = false;
    };
  }, []);
  return names;
}
const nameOf = (names: Record<string, string> | undefined, id: string | undefined) => (!id ? undefined : names ? (names[id] ?? null) : undefined);
const titleName = (n: string | null | undefined) => (n === undefined ? "…" : n === null ? "an interview that isn't on your list" : n);

/** The fares as the search returned them (see checkFlightOffers); undefined while checking. */
export function useCheckedOffers(items: { legKey?: string; offer?: unknown }[]) {
  const [checked, setChecked] = useState<Awaited<ReturnType<typeof checkFlightOffers>>>();
  const sig = JSON.stringify(items.map((f) => [f.legKey, (f.offer as { id?: string } | undefined)?.id]));
  useEffect(() => {
    if (!items.length) return;
    let live = true;
    checkFlightOffers(items.map((f) => ({ legKey: f.legKey, offer: f.offer })))
      .then((c) => live && setChecked(c))
      .catch(() => live && setChecked(items.map(() => null)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return checked;
}

/** Shared frame: title, body, Apply / Not now. Typing in the chat while it waits answers it instead. */
function Proposal({
  title,
  children,
  status,
  respond,
  result,
  apply,
  applyLabel = "Apply",
  ready = true,
}: {
  title: string;
  children: React.ReactNode;
  status: Status;
  respond?: (r: unknown) => Promise<void>;
  result?: string;
  apply: () => Promise<unknown>;
  applyLabel?: string;
  ready?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  usePendingAnswer(status === "executing" && !!respond, (text) => void respond?.({ answer: "replied instead", text }));
  let outcome: string | undefined;
  try {
    outcome = result ? (JSON.parse(result) as { answer?: string }).answer : undefined;
  } catch {}
  return (
    <Card size="sm" className={cn(status === "executing" && "ring-2 ring-chart-1/50")}>
      <CardHeader>
        <CardTitle className="font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">{children}</CardContent>
      <CardFooter className="gap-2">
        {status === "complete" ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {outcome === "applied" && <Check className="size-4" aria-hidden />}
            {outcome === "applied" ? "Done" : outcome === "error" ? "Didn't save" : "Not applied"}
          </span>
        ) : (
          <>
            <Button
              size="sm"
              disabled={status !== "executing" || saving || !ready}
              onClick={async () => {
                setSaving(true);
                try {
                  const out = await apply();
                  router.refresh();
                  await respond?.({ answer: "applied", ...(out ? { result: out } : {}) });
                } catch (e) {
                  toast.error("That didn't save.");
                  await respond?.({ answer: "error", error: e instanceof Error ? e.message : "save failed" });
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              {applyLabel}
            </Button>
            <Button size="sm" variant="outline" disabled={status !== "executing" || saving} onClick={() => respond?.({ answer: "not now" })}>
              Not now
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}

type Ev = { kind?: keyof typeof EVENT_LABEL; title?: string; date?: string; startTime?: string; endTime?: string; inPerson?: boolean; location?: string };
function EventLine({ e }: { e: Ev }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2">
      <span>{e.date ? fmtDay(e.date) : "…"}</span>
      <span className="text-muted-foreground">
        {e.title || (e.kind ? EVENT_LABEL[e.kind] : "")}
        {e.startTime ? ` · ${fmtTime(e.startTime)}${e.endTime ? `–${fmtTime(e.endTime)}` : ""}` : ""}
        {e.location ? ` · ${e.location}` : ""}
      </span>
      {e.inPerson === false && <Badge variant="quiet">Virtual</Badge>}
    </li>
  );
}

export function InterviewsCard(p: CardProps<z.infer<typeof proposeInterviewsSchema>>) {
  const items = p.args.interviews ?? [];
  return (
    <Proposal
      {...p}
      title={`Add ${items.length || ""} interview${items.length === 1 ? "" : "s"}`}
      applyLabel="Add"
      ready={items.every((i) => i.events?.length)}
      apply={() =>
        agentAddInterviews(
          items.map((i) => ({
            programId: i.programId,
            place: i.place ? { ...i.place, city: i.place.city ?? "", state: i.place.state ?? "" } : undefined,
            status: i.status,
            events: (i.events ?? []).map((e) => ({ ...e, inPerson: e.inPerson ?? true })),
          })),
        )
      }
    >
      <ul className="space-y-2">
        {items.map((i, n) => (
          <li key={n}>
            <p className="font-medium">
              {i.label}
              {i.place && !i.programId && <span className="font-normal text-muted-foreground"> · {i.place.city || i.place.address || "location to set"}</span>}
            </p>
            <ul className="mt-0.5 space-y-0.5">{(i.events ?? []).map((e, k) => <EventLine key={k} e={e} />)}</ul>
          </li>
        ))}
      </ul>
    </Proposal>
  );
}

export function EventsCard(p: CardProps<z.infer<typeof proposeEventsSchema>>) {
  const events = p.args.events ?? [];
  const name = nameOf(useInterviewNames(), p.args.interviewId);
  return (
    <Proposal
      {...p}
      title={`Add to ${titleName(name)}`}
      applyLabel="Add"
      ready={!!name && events.length > 0}
      apply={() => agentAddEvents(p.args.interviewId!, events.map((e) => ({ ...e, inPerson: e.inPerson ?? true })))}
    >
      <ul className="space-y-0.5">{events.map((e, k) => <EventLine key={k} e={e} />)}</ul>
    </Proposal>
  );
}

export function InterviewUpdateCard(p: CardProps<z.infer<typeof proposeInterviewUpdateSchema>>) {
  const a = p.args;
  const rows = [
    a.status && ["Status", a.status],
    a.address !== undefined && ["Where", a.address || "Program's hospital"],
    a.airport !== undefined && ["Fly into", a.airport || "Automatic"],
    a.continueFromPrevious && ["From the interview before", { auto: "Automatic", stay: "Stay on the road", home: "Go home" }[a.continueFromPrevious]],
    a.notes !== undefined && ["Notes", a.notes || "(cleared)"],
  ].filter(Boolean) as [string, string][];
  const name = nameOf(useInterviewNames(), a.interviewId);
  return (
    <Proposal
      {...p}
      title={`Update ${titleName(name)}`}
      applyLabel="Save"
      ready={!!name}
      apply={() => agentUpdateInterview(a.interviewId!, { status: a.status, address: a.address, airport: a.airport, notes: a.notes, continueFromPrevious: a.continueFromPrevious })}
    >
      {a.why && <p>{a.why}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Proposal>
  );
}

export function TripPlanCard(p: CardProps<z.infer<typeof proposeTripPlanSchema>>) {
  const a = p.args;
  const flights = a.flights ?? [];
  const checked = useCheckedOffers(p.status === "inProgress" ? [] : flights);
  // Only real fares count: what the search returned, and nothing for legs whose booked flight stays.
  const total = checked ? checked.reduce((n, c) => n + (c && !c.booked ? c.offer.price : 0), 0) : 0;
  const allReal = !!checked && checked.length === flights.length && checked.every((c) => !!c);
  const names = useInterviewNames();
  const gapsOk = !names || (a.gaps ?? []).every((g) => !!names[g.interviewId]);
  return (
    <Proposal {...p} title={a.title ?? "Trip plan"} ready={!!names && gapsOk && (flights.length === 0 || allReal)} apply={() => agentApplyTripPlan({ gaps: a.gaps?.map((g) => ({ interviewId: g.interviewId, stay: g.stay })), flights })}>
      {a.summary && <p>{a.summary}</p>}
      {!!a.gaps?.length && (
        <ul className="space-y-0.5">
          {a.gaps.map((g) => (
            <li key={g.interviewId}>
              <span className="text-muted-foreground">Before {titleName(nameOf(names, g.interviewId))}:</span> {g.stay === true ? "stay on the road" : g.stay === false ? "go home" : "automatic"}
            </li>
          ))}
        </ul>
      )}
      {flights.length > 0 && (
        <ul className="space-y-1">
          {flights.map((f, i) => {
            const c = checked?.[i];
            if (!checked) return <li key={f.legKey ?? i} className="text-muted-foreground">Checking the fare…</li>;
            if (!c) return <li key={f.legKey ?? i} className="text-destructive">A flight that isn&apos;t from a search, so it can&apos;t be saved. Ask for it to be searched again.</li>;
            const o = c.offer;
            return (
              <li key={f.legKey ?? i} className="flex flex-wrap justify-between gap-2">
                <span>
                  {o.from} → {o.to} · {fmtDay(o.departLocal)} {fmtTime(o.departLocal)}–{fmtTime(o.arriveLocal)}
                  {o.arriveLocal.slice(0, 10) !== o.departLocal.slice(0, 10) && ` ${fmtDay(o.arriveLocal)}`}
                  <span className="text-muted-foreground"> · {o.airlineName} {o.segments.map((s) => s.flightNumber).join("+")}</span>
                  {o.provider === "sample" && <span className="text-status-warning-foreground"> · sample fare</span>}
                </span>
                {c.booked ? <span className="text-muted-foreground">You&apos;ve booked this leg: kept</span> : <span>{money(o.price)}</span>}
              </li>
            );
          })}
          {checked && (
            <li className="flex justify-between border-t pt-1 font-medium">
              <span>Flights</span>
              <span>{money(total)}</span>
            </li>
          )}
        </ul>
      )}
      {flights.some((f) => f.offer?.provider === "sample") && <p className="text-xs text-status-warning-foreground">Includes sample fares</p>}
    </Proposal>
  );
}

export function HomeBaseCard(p: CardProps<z.infer<typeof proposeHomeBaseSchema>>) {
  const a = p.args;
  return (
    <Proposal {...p} title="Set home base" applyLabel="Save" apply={() => agentSetHomeBase(a)}>
      {a.address && <p>{a.address}</p>}
      {a.airport && <p>Home airport {a.airport}</p>}
      {a.maxDriveHours != null && <p>Drive anything under {a.maxDriveHours} hours</p>}
    </Proposal>
  );
}

export function HotelCard(p: CardProps<z.infer<typeof proposeHotelSchema>>) {
  const a = p.args;
  const name = nameOf(useInterviewNames(), a.stay?.key?.split("@")[0]);
  // Prices and details as the hotel search returned them, not as the helper wrote them.
  const [real, setReal] = useState<HotelOption | null>();
  const sig = `${a.stay?.key}|${(a.hotel as { id?: string } | undefined)?.id}`;
  useEffect(() => {
    if (p.status === "inProgress" || !a.stay?.key || !a.hotel) return;
    let live = true;
    checkHotelOffer({ key: a.stay.key }, a.hotel)
      .then((r) => live && setReal(r))
      .catch(() => live && setReal(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, p.status]);
  const h = real ?? (real === null ? undefined : a.hotel);
  return (
    <Proposal {...p} title={`Hotel for ${titleName(name)}`} applyLabel="Pick" ready={!!(a.stay && real && name)} apply={() => pickHotel(a.stay!, real as never)}>
      {real === null && <p className="text-destructive">This hotel isn&apos;t from a search for these dates, so it can&apos;t be saved. Ask for it to be searched again.</p>}
      {h?.name && <p className="font-medium">{h.name}</p>}
      {a.stay && (
        <p className="text-muted-foreground">
          {fmtDay(a.stay.checkIn)} → {fmtDay(a.stay.checkOut)} · {a.stay.nights} night{a.stay.nights > 1 ? "s" : ""}
        </p>
      )}
      {h && real === undefined && <p className="text-muted-foreground">Checking the rate…</p>}
      {real && (
        <p>
          {real.nightly != null && `${money(real.nightly)}/night`}
          {real.total != null && ` · ${money(real.total)} total`}
          {real.miles != null && ` · ${real.miles} mi away`}
          {real.rating != null && ` · ${real.rating.toFixed(1)}★`}
        </p>
      )}
      {a.why && <p>{a.why}</p>}
      {h?.provider === "sample" && <p className="text-xs text-status-warning-foreground">Sample hotel</p>}
    </Proposal>
  );
}

type FeedbackArgs = z.infer<typeof confirmFeedbackSchema>;
type FeedbackKey = Exclude<keyof FeedbackArgs, "page">;
const FEEDBACK_FIELDS: { k: FeedbackKey; label: string; long?: boolean; options?: [string, string][] }[] = [
  { k: "title", label: "Short name" },
  { k: "type", label: "Kind", options: [["idea", "An idea or something new"], ["problem", "Something isn't working"], ["other", "Something else"]] },
  { k: "summary", label: "What you'd like", long: true },
  { k: "problem", label: "What's hard now", long: true },
  { k: "situation", label: "When it comes up", long: true },
  { k: "idealOutcome", label: "How it should work", long: true },
  { k: "importance", label: "How much it would help", options: [["nice_to_have", "Nice to have"], ["would_help", "Would help"], ["important", "Important"]] },
];

/** The helper's write-up, every field editable before it's sent. */
export function FeedbackCard(p: CardProps<FeedbackArgs>) {
  const [edits, setEdits] = useState<Partial<FeedbackArgs>>({});
  const v = { ...p.args, ...edits };
  const editable = p.status === "executing";
  return (
    <Proposal
      {...p}
      title={v.type === "problem" ? "Send this problem report?" : "Send this feedback?"}
      applyLabel="Send"
      ready={!!(v.title?.trim() && v.summary?.trim() && v.importance)}
      apply={() => sendHelperFeedback({ ...v, title: v.title!, summary: v.summary! })}
    >
      {FEEDBACK_FIELDS.map(({ k, label, long, options }) => {
        const value = (v[k] as string | undefined) ?? "";
        if (!editable) {
          if (!value) return null;
          const shown = options?.find(([o]) => o === value)?.[1] ?? value;
          return (
            <div key={k}>
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="whitespace-pre-line">{shown}</p>
            </div>
          );
        }
        const id = `fb-${k}`;
        const set = (x: string) => setEdits((e) => ({ ...e, [k]: x }));
        return (
          <div key={k} className="space-y-1">
            <label htmlFor={id} className="block text-xs text-muted-foreground">
              {label}
            </label>
            {options ? (
              <select id={id} value={value} onChange={(e) => set(e.target.value)} className="h-9 w-full rounded-lg border bg-background px-2 text-sm">
                {options.map(([o, l]) => (
                  <option key={o} value={o}>
                    {l}
                  </option>
                ))}
              </select>
            ) : long ? (
              <textarea id={id} rows={2} value={value} onChange={(e) => set(e.target.value)} className="w-full rounded-lg border bg-background px-2 py-1.5 text-sm" />
            ) : (
              <input id={id} value={value} onChange={(e) => set(e.target.value)} className="h-9 w-full rounded-lg border bg-background px-2 text-sm" />
            )}
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">It goes to the people who build the app. Change anything before you send it.</p>
    </Proposal>
  );
}
