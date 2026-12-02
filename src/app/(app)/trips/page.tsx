import Link from "next/link";
import { BedDouble, Car, Plane, TriangleAlert } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { estimatedFare, getSeasonPlan, shortName, stayCost } from "@/lib/data";
import { seasonMapData } from "@/lib/map-data";
import { fmtDay, fmtHours, fmtRange, fmtTime, money } from "@/lib/format";
import { windowTooShort } from "@/lib/itinerary";
import { formatDuration } from "@/lib/flights/types";
import { GapButton } from "./GapButton";

export default async function TripsPage() {
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const gapBefore = new Map(s.plan.gaps.map((g) => [g.interviewId, g]));
  const map = seasonMapData(s);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Trips</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-normal tracking-tight">Trips</h1>
        <p className="text-sm text-muted-foreground">
          From {s.profile.homeAirport ?? "home (not set)"} · drive anything under {fmtHours(s.profile.maxDriveHours)} ·{" "}
          <Link href="/settings" className="underline">
            change
          </Link>
        </p>
      </div>

      {!s.hasHome && (
        <Card>
          <CardContent>
            Set your <Link href="/settings" className="font-medium underline">home base</Link> to plan flights from home.
          </CardContent>
        </Card>
      )}

      <SeasonMap points={map.points} routes={map.routes} height={320} />

      {s.plan.trips.map((t) => {
        const first = t.stops[0];
        const gap = gapBefore.get(first.interviewId);
        const fl = t.legs.filter((l) => l.mode === "fly");
        const stays = s.stays.filter((x) => x.tripIndex === t.index);
        const cost = fl.reduce((n, l) => n + (s.picks.get(l.key)?.offer.price ?? estimatedFare(l)), 0) + stays.reduce((n, x) => n + stayCost(s, x), 0);
        return (
          <section key={t.index} id={`trip-${t.index + 1}`} className="scroll-mt-6 space-y-2">
            {gap && gap.freeDays > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground">
                <span>
                  {gap.freeDays} free day{gap.freeDays > 1 ? "s" : ""} before {labels.get(first.interviewId)}: {gap.stayOnRoad ? "staying on the road" : "going home"}
                  {gap.automatic ? " (automatic)" : ""}.
                </span>
                {gap.automatic ? (
                  <GapButton interviewId={first.interviewId} value={!gap.stayOnRoad} label={gap.stayOnRoad ? "Go home instead" : "Stay on the road instead"} />
                ) : (
                  <GapButton interviewId={first.interviewId} value={null} label="Back to automatic" />
                )}
              </div>
            )}
            <Card className="gap-0 py-0">
              <CardHeader className="py-4">
                <CardTitle className="font-medium">
                  <span className="text-muted-foreground">Trip {t.index + 1} · </span>
                  {fmtRange(t.start, t.end)} · {t.stops.map((x) => labels.get(x.interviewId)).join(" → ")}
                </CardTitle>
                <CardAction className="text-sm text-muted-foreground">{cost ? `~${money(cost)} flights + hotels` : "No flights"}</CardAction>
              </CardHeader>
              <ol>
                {t.legs.map((l) => {
                  const pick = s.picks.get(l.key);
                  const tight = windowTooShort(l);
                  const to = l.to.kind === "stop" ? labels.get(l.to.interviewId) : "Home";
                  const from = l.from.kind === "stop" ? labels.get(l.from.interviewId) : "Home";
                  // After each arrival leg, the interview's own day.
                  const stop = l.to.kind === "stop" ? t.stops.find((x) => x.interviewId === (l.to as { interviewId: string }).interviewId) : null;
                  return (
                    <li key={l.key} className="border-t px-6 py-3.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                          {l.mode === "fly" ? <Plane className="size-4" aria-hidden /> : <Car className="size-4" aria-hidden />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {l.mode === "fly" ? `${l.fromAirport ?? "?"} → ${l.toAirport ?? "?"}` : `Drive ${from} → ${to}`}
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              · {fmtDay(l.date)} · leave after {fmtTime(l.earliestDepart)}, arrive by {fmtTime(l.latestArrive)}
                            </span>
                          </p>
                          {pick ? (
                            <p className="text-sm text-muted-foreground">
                              {pick.offer.airlineName} {pick.offer.segments.map((x) => x.flightNumber).join(" + ")} · {fmtTime(pick.offer.departLocal)} – {fmtTime(pick.offer.arriveLocal)} ·{" "}
                              {pick.offer.stops ? `${pick.offer.stops} stop` : "nonstop"} · {formatDuration(pick.offer.durationMin)}
                            </p>
                          ) : l.mode === "drive" && l.driveHours != null ? (
                            <p className="text-sm text-muted-foreground">About {fmtHours(l.driveHours)}</p>
                          ) : null}
                        </div>
                        {tight && (
                          <Badge variant="warning">
                            <TriangleAlert aria-hidden /> Window too short
                          </Badge>
                        )}
                        {pick && <Badge variant={pick.status === "booked" ? "success" : "info"}>{pick.status === "booked" ? "Booked" : "Picked"}</Badge>}
                        {pick && <span className="text-lg font-light tabular-nums">{money(pick.offer.price)}</span>}
                        {l.mode === "fly" && l.fromAirport && l.toAirport && (
                          <Link href={`/trips/leg?key=${encodeURIComponent(l.key)}`} className={buttonVariants({ variant: pick ? "outline" : "default", size: "sm", className: "rounded-full" })}>
                            {pick ? "Change" : "Pick a flight"}
                          </Link>
                        )}
                      </div>
                      {stop && (
                        <p className="mt-2 ml-11 rounded-xl bg-muted px-3 py-2 text-sm">
                          <Link href={`/interviews/${stop.interviewId}`} className="font-medium hover:underline">
                            {labels.get(stop.interviewId)}
                          </Link>{" "}
                          <span className="text-muted-foreground">
                            · {fmtRange(stop.firstDate, stop.lastDate)} · free from {fmtTime(stop.freeFrom)}
                          </span>
                        </p>
                      )}
                      {stop &&
                        stays
                          .filter((x) => x.interviewId === stop.interviewId)
                          .map((x) => {
                            const hp = s.hotelPicks.get(x.key);
                            return (
                              <div key={x.key} className="mt-2 ml-11 flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm">
                                <BedDouble className="size-4 text-muted-foreground" aria-hidden />
                                <span className="min-w-0 flex-1">
                                  {hp ? <span className="font-medium">{hp.hotel.name}</span> : <span className="font-medium">Hotel</span>}
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · {fmtDay(x.checkIn)} → {fmtDay(x.checkOut)} · {x.nights} night{x.nights > 1 ? "s" : ""}
                                    {hp?.hotel.nightly != null && ` · ${money(hp.hotel.nightly)}/night`}
                                  </span>
                                </span>
                                {hp && <Badge variant={hp.status === "booked" ? "success" : "info"}>{hp.status === "booked" ? "Booked" : "Picked"}</Badge>}
                                <Link href={`/trips/stay?key=${encodeURIComponent(x.key)}`} className={buttonVariants({ variant: hp ? "outline" : "default", size: "sm", className: "rounded-full" })}>
                                  {hp ? "Change" : "Pick a hotel"}
                                </Link>
                              </div>
                            );
                          })}
                    </li>
                  );
                })}
              </ol>
            </Card>
          </section>
        );
      })}

      {s.plan.local.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">Drives from home</CardTitle>
          </CardHeader>
          <ul>
            {s.plan.local.map((l) => (
              <li key={l.interviewId} className="flex flex-wrap items-center gap-3 border-t px-6 py-3">
                <Car className="size-4 text-muted-foreground" aria-hidden />
                <Link href={`/interviews/${l.interviewId}`} className="font-medium hover:underline">
                  {labels.get(l.interviewId)}
                </Link>
                <span className="text-sm text-muted-foreground">{fmtRange(l.firstDate, l.lastDate)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
