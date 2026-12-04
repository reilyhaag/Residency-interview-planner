import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/auth";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { costOf, getSeasonPlan, picksOf, shortName } from "@/lib/data";
import { findIssues, ISSUE_LABEL } from "@/lib/issues";
import { seasonMapData } from "@/lib/map-data";
import { fmtRange, money } from "@/lib/format";
import { TripCard, tripHref } from "../TripCard";
import { GapButton } from "../GapButton";

/** One trip on its own: its map, anything that needs a look, flights, drives and hotels. */
export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  // The id is the trip's first interview; if trips regrouped since, find the trip that interview is now on.
  const trip = s.plan.trips.find((t) => t.stops[0].interviewId === id) ?? s.plan.trips.find((t) => t.stops.some((x) => x.interviewId === id));
  if (!trip) notFound();
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const map = seasonMapData(s, trip.index);
  const ids = new Set(trip.stops.map((x) => x.interviewId));
  const legKeys = new Set(trip.legs.map((l) => l.key));
  const issues = findIssues(s.plan, labels, picksOf(s)).filter(
    (i) => (i.interviewId && ids.has(i.interviewId)) || [...ids].some((x) => i.href === `/interviews/${x}`) || [...legKeys].some((k) => i.href.includes(encodeURIComponent(k))),
  );
  const gap = s.plan.gaps.find((g) => g.interviewId === trip.stops[0].interviewId);
  const c = costOf(s, trip.index);
  const prev = s.plan.trips[trip.index - 1];
  const next = s.plan.trips[trip.index + 1];

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <Link href="/trips">Trips</Link> <span aria-hidden>/</span>{" "}
        <span className="text-foreground">Trip {trip.index + 1}</span>
      </nav>

      <section className="hero-wash flex flex-wrap items-end gap-6 rounded-3xl border p-6 md:p-8">
        <div className="min-w-0 flex-[999_1_28rem]">
          <p className="text-sm text-muted-foreground">
            Trip {trip.index + 1} · {fmtRange(trip.start, trip.end)}
          </p>
          <h1 className="mt-1 text-3xl font-normal tracking-tight">{trip.stops.map((x) => labels.get(x.interviewId)).join(" → ")}</h1>
          <dl className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3">
            <div>
              <dd className="text-3xl font-light tabular-nums">~{money(c.total)}</dd>
              <dt className="text-sm text-muted-foreground">Total{c.estimated ? " (some estimated)" : ""}</dt>
            </div>
            <div>
              <dd className="text-3xl font-light tabular-nums">~{money(c.airfare)}</dd>
              <dt className="text-sm text-muted-foreground">
                {c.flights} flight{c.flights === 1 ? "" : "s"} · {c.flightsPicked} picked
              </dt>
            </div>
            <div>
              <dd className="text-3xl font-light tabular-nums">~{money(c.hotels)}</dd>
              <dt className="text-sm text-muted-foreground">
                {c.nights} hotel night{c.nights === 1 ? "" : "s"} · {c.staysPicked} picked
              </dt>
            </div>
          </dl>
        </div>
        <div className="flex gap-2">
          {prev && (
            <Link href={tripHref(prev)} className={buttonVariants({ variant: "outline", size: "sm", className: "rounded-full" })}>
              <ChevronLeft aria-hidden /> Trip {prev.index + 1}
            </Link>
          )}
          {next && (
            <Link href={tripHref(next)} className={buttonVariants({ variant: "outline", size: "sm", className: "rounded-full" })}>
              Trip {next.index + 1} <ChevronRight aria-hidden />
            </Link>
          )}
        </div>
      </section>

      {issues.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">Needs a look</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {issues.map((i) => (
              <div key={i.title + i.kind} className="rounded-2xl bg-muted p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <Link href={i.href} className="font-medium hover:underline">
                    {i.title}
                  </Link>
                  <span className="shrink-0 text-xs font-medium text-chart-1">
                    {ISSUE_LABEL[i.kind]}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{i.detail}</p>
                {i.kind === "gap" && i.interviewId && <GapButton interviewId={i.interviewId} value={true} undo={null} label="Stay on the road" className="mt-2" />}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {gap && gap.freeDays > 0 && !issues.some((i) => i.kind === "gap") && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground">
          <span>
            {gap.freeDays} free day{gap.freeDays > 1 ? "s" : ""} before this trip: {gap.stayOnRoad ? "staying on the road" : "going home"}
            {gap.automatic ? " (automatic)" : ""}.
          </span>
          {gap.automatic ? (
            <GapButton interviewId={gap.interviewId} value={!gap.stayOnRoad} undo={null} label={gap.stayOnRoad ? "Go home instead" : "Stay on the road instead"} />
          ) : (
            <GapButton interviewId={gap.interviewId} value={null} undo={gap.stayOnRoad} label="Back to automatic" />
          )}
        </div>
      )}

      <SeasonMap points={map.points} routes={map.routes} height={340} />

      <TripCard s={s} trip={trip} labels={labels} />
    </div>
  );
}
