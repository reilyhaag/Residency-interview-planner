import Link from "next/link";
import { ArrowUpRight, CalendarDays, CircleDollarSign, House, Map as MapIcon, Plane, Route, TriangleAlert } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { costOf, getSeasonPlan, picksOf, shortName } from "@/lib/data";
import { findIssues, ISSUE_LABEL } from "@/lib/issues";
import { seasonMapData } from "@/lib/map-data";
import { fmtLong, fmtRange, money } from "@/lib/format";
import { daysBetween, legNeedsLook } from "@/lib/itinerary";
import { GapButton } from "./trips/GapButton";

export default async function OverviewPage() {
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  const today = new Date().toISOString().slice(0, 10);
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const flights = s.legs.filter((l) => l.mode === "fly");
  const picked = flights.filter((l) => s.picks.has(l.key)).length;
  const cost = costOf(s);
  const k = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : money(n));
  const issues = findIssues(s.plan, labels, picksOf(s));
  const firstDate = s.rows.flatMap((r) => r.events.map((e) => e.date)).filter((d) => d >= today).sort()[0];
  const map = seasonMapData(s);
  const share = flights.length ? picked / flights.length : 0;
  // Gauge: a 180° arc; the knob sits at the share picked.
  const angle = Math.PI * (1 - share);
  const knob = { x: 120 + 90 * Math.cos(angle), y: 130 - 90 * Math.sin(angle) };

  const stats = [
    { icon: CalendarDays, value: s.rows.filter((r) => r.interview.status !== "cancelled").length, label: "Interviews" },
    { icon: Route, value: s.plan.trips.length, label: `Trips · ${s.plan.local.length} drives` },
    { icon: Plane, value: flights.length, label: "Flights" },
    { icon: CircleDollarSign, value: k(cost.total), label: `Est. total · ${k(cost.airfare)} air + ${k(cost.hotels)} hotels` },
  ];

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        Home <span aria-hidden>/</span> <span className="text-foreground">Overview</span>
      </nav>

      <section className="hero-wash flex flex-wrap items-center gap-6 rounded-3xl border p-6 md:p-8">
        <div className="min-w-0 flex-[999_1_28rem]">
          <h1 className="text-3xl font-normal tracking-tight">{s.rows.length ? "Your interview season" : "Welcome"}</h1>
          <p className="mt-1.5 text-muted-foreground">
            {fmtLong(today)}
            {firstDate && ` · next interview in ${daysBetween(today, firstDate)} days`}
          </p>
          <dl className="mt-7 grid grid-cols-2 gap-5 sm:grid-cols-4">
            {stats.map(({ icon: Icon, value, label }) => (
              <div key={label}>
                <dt className="sr-only">{label}</dt>
                <dd className="flex items-center gap-2.5">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-card">
                    <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                  </span>
                  <span className="text-3xl font-light tabular-nums">{value}</span>
                </dd>
                <dd className="mt-1 text-sm text-muted-foreground">{label}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="flex flex-[1_1_15rem] justify-center">
          <svg width="240" height="150" viewBox="0 0 240 150" role="img" aria-label={`${picked} of ${flights.length} flights picked`}>
            <path d="M30 130 A90 90 0 0 1 210 130" fill="none" className="stroke-card" strokeWidth="14" strokeLinecap="round" />
            {share > 0 && (
              <path d={`M30 130 A90 90 0 0 1 ${knob.x.toFixed(1)} ${knob.y.toFixed(1)}`} fill="none" className="stroke-chart-1" strokeWidth="14" strokeLinecap="round" />
            )}
            <circle cx={knob.x} cy={knob.y} r="8" className="fill-card stroke-chart-1" strokeWidth="3" />
            <text x="120" y="112" textAnchor="middle" className="fill-foreground text-3xl font-light">
              {picked} / {flights.length}
            </text>
            <text x="120" y="134" textAnchor="middle" className="fill-muted-foreground text-[13px]">
              flights picked
            </text>
          </svg>
        </div>
      </section>

      {!s.hasHome && (
        <Card className="border-chart-1/40">
          <CardContent className="flex flex-wrap items-center gap-3">
            <House className="size-5 text-chart-1" aria-hidden />
            <p className="flex-1">Set your home base so trips start and end in the right place, and nearby interviews become drives.</p>
            <Link href="/settings" className={buttonVariants()}>
              Set home base
            </Link>
          </CardContent>
        </Card>
      )}
      {!s.rows.length && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3">
            <CalendarDays className="size-5 text-chart-1" aria-hidden />
            <p className="flex-1">Paste your interview list (dates and programs) and the planner works out trips, flights and drives.</p>
            <Link href="/interviews" className={buttonVariants()}>
              Add interviews
            </Link>
          </CardContent>
        </Card>
      )}

      <Card className="gap-3 overflow-hidden pb-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5 font-medium">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted">
              <MapIcon className="size-4 text-muted-foreground" aria-hidden />
            </span>
            Season map
          </CardTitle>
          <CardAction>
            <Link href="/trips" aria-label="Open trips" className={buttonVariants({ variant: "outline", size: "icon-sm", className: "rounded-full" })}>
              <ArrowUpRight aria-hidden />
            </Link>
          </CardAction>
        </CardHeader>
        <SeasonMap points={map.points} routes={map.routes} height={420} />
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-medium">Needs a look</CardTitle>
          <CardAction>
            <Badge variant={issues.length ? "warning" : "success"}>{issues.length || "All clear"}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          {!issues.length && <p className="text-sm text-muted-foreground">No overlaps, impossible connections or costly gaps right now.</p>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="py-4">
          <CardTitle className="font-medium">Trips</CardTitle>
          <CardAction>
            <Link href="/trips" className={buttonVariants({ variant: "outline", size: "sm" })}>
              All trips
            </Link>
          </CardAction>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-5 py-2.5 font-medium">Dates</th>
                <th className="px-2 py-2.5 font-medium">Interviews</th>
                <th className="px-2 py-2.5 font-medium">Route</th>
                <th className="px-2 py-2.5 font-medium">Flights</th>
                <th className="px-2 py-2.5 font-medium">Flights + hotels</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {s.plan.trips.map((t) => {
                const fl = t.legs.filter((l) => l.mode === "fly");
                const done = fl.filter((l) => s.picks.has(l.key)).length;
                const c = costOf(s, t.index);
                const tight = t.legs.some((l) => legNeedsLook(l, t.stops, s.picks.get(l.key)));
                return (
                  <tr key={t.index} className="relative cursor-pointer border-t hover:bg-muted/50 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-inset">
                    <td className="px-5 py-3 whitespace-nowrap">{fmtRange(t.start, t.end)}</td>
                    <td className="px-2 py-3">
                      <Link href={`/trips/${t.stops[0].interviewId}`} className="hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
                        {t.stops.map((x) => labels.get(x.interviewId)).join(", ")}
                      </Link>
                    </td>
                    <td className="px-2 py-3 text-muted-foreground">
                      {t.legs.map((l) => (l.mode === "drive" ? "drive" : `${s.picks.get(l.key)?.offer.from ?? l.fromAirport ?? "?"}→${s.picks.get(l.key)?.offer.to ?? l.toAirport ?? "?"}`)).join(" · ")}
                    </td>
                    <td className="px-2 py-3 tabular-nums">
                      {done} / {fl.length}
                    </td>
                    <td className="px-2 py-3 tabular-nums">
                      {c.total ? `~${money(c.total)}${c.estimated ? " est." : ""}` : "—"}
                      {c.hotels > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {money(c.airfare)} air + {money(c.hotels)} hotels{c.cars ? ` + ${money(c.cars)} car` : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {tight ? (
                        <Badge variant="warning">
                          <TriangleAlert aria-hidden /> Check timing
                        </Badge>
                      ) : done === fl.length ? (
                        <Badge variant="info">Picked</Badge>
                      ) : (
                        <Badge variant="quiet">To book</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!s.plan.trips.length && (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-muted-foreground">
                    No trips yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {s.plan.local.length > 0 && (
          <p className="border-t px-5 py-3 text-sm text-muted-foreground">
            Drives from home: {s.plan.local.map((l) => labels.get(l.interviewId)).join(", ")}
          </p>
        )}
      </Card>
    </div>
  );
}
