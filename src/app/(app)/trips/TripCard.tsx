import Link from "next/link";
import { BedDouble, Car, Plane, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { costOf, type SeasonPlan } from "@/lib/data";
import { fmtDay, fmtHours, fmtRange, fmtTime, money } from "@/lib/format";
import { windowTooShort, type Trip } from "@/lib/itinerary";
import { formatDuration } from "@/lib/flights/types";

/** A trip's own page, keyed by its first interview so the link survives other trips being added or removed. */
export const tripHref = (t: Pick<Trip, "stops">) => `/trips/${t.stops[0].interviewId}`;

/** One trip: its legs with picked flights or drives, each interview's day, and its hotel nights. */
export function TripCard({ s, trip: t, labels }: { s: SeasonPlan; trip: Trip; labels: Map<string, string> }) {
  const stays = s.stays.filter((x) => x.tripIndex === t.index);
  const c = costOf(s, t.index);
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="py-4">
        <CardTitle className="font-medium">
          <Link href={tripHref(t)} className="hover:underline">
            <span className="text-muted-foreground">Trip {t.index + 1} · </span>
            {fmtRange(t.start, t.end)} · {t.stops.map((x) => labels.get(x.interviewId)).join(" → ")}
          </Link>
        </CardTitle>
        <CardAction className="text-sm text-muted-foreground">{c.total ? `~${money(c.total)} · ${money(c.airfare)} flights + ${money(c.hotels)} hotels` : "No flights or hotels"}</CardAction>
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
  );
}
