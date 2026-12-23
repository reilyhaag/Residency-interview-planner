import { Fragment } from "react";
import Link from "next/link";
import { BedDouble, Car, Plane, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { costOf, type SeasonPlan } from "@/lib/data";
import { fmtDay, fmtHours, fmtRange, fmtTime, money } from "@/lib/format";
import { pickProblem, windowTooShort, type Trip } from "@/lib/itinerary";
import { carlessDrives, carRentalUrl } from "@/lib/rental";
import { rideshareEstimate } from "@/lib/google/maps";
import { formatDuration } from "@/lib/flights/types";
import { GapButton } from "./GapButton";
import { RentalCard } from "./RentalCard";

/** A trip's own page, keyed by its first interview so the link survives other trips being added or removed. */
export const tripHref = (t: Pick<Trip, "stops">) =>
  `/trips/${t.stops[0].interviewId}`;

/** One trip: its legs with picked flights or drives, each interview's day, and its hotel nights. */
export function TripCard({
  s,
  trip: t,
  labels,
}: {
  s: SeasonPlan;
  trip: Trip;
  labels: Map<string, string>;
}) {
  const stays = s.stays.filter((x) => x.tripIndex === t.index);
  const c = costOf(s, t.index);
  const carlessList = carlessDrives(t);
  const carless = new Map(carlessList.map((d) => [d.leg.key, d]));
  // Rental car: the one they added for an interview on this trip, else defaults from the flights.
  const rental =
    s.rentals.find((r) =>
      t.stops.some((x) => x.interviewId === r.interviewId),
    ) ?? null;
  const flown = t.legs.filter((l) => l.mode === "fly");
  const pickOf = (l: (typeof t.legs)[number]) => s.picks.get(l.key)?.offer;
  const firstIn = flown.find((l) => l.to.kind === "stop");
  const lastOut = [...flown].reverse().find((l) => l.from.kind === "stop");
  const need = carlessList[0];
  const rentalDefaults = {
    pickup:
      need?.pickup ??
      (firstIn ? (pickOf(firstIn)?.to ?? firstIn.toAirport ?? "") : ""),
    pickupDate:
      need?.from ??
      (firstIn
        ? (pickOf(firstIn)?.arriveLocal.slice(0, 10) ?? firstIn.date)
        : t.start),
    dropoff:
      carlessList.at(-1)?.dropoff ??
      (lastOut ? (pickOf(lastOut)?.from ?? lastOut.fromAirport ?? "") : ""),
    dropoffDate:
      carlessList.at(-1)?.until ??
      (lastOut
        ? (pickOf(lastOut)?.departLocal.slice(0, 10) ?? lastOut.date)
        : t.end),
  };
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="py-4">
        <CardTitle className="font-medium">
          <Link href={tripHref(t)} className="hover:underline">
            <span className="text-muted-foreground">Trip {t.index + 1} · </span>
            {fmtRange(t.start, t.end)} ·{" "}
            {t.stops.map((x) => labels.get(x.interviewId)).join(" → ")}
          </Link>
        </CardTitle>
        <CardAction className="text-sm text-muted-foreground">
          {c.total
            ? `~${money(c.total)} · ${money(c.airfare)} flights + ${money(c.hotels)} hotels${c.cars ? ` + ${money(c.cars)} car` : ""}${c.estimated ? " (some estimated)" : ""}`
            : "No flights or hotels"}
        </CardAction>
      </CardHeader>
      <ol>
        {t.legs.map((l) => {
          const pick = s.picks.get(l.key);
          // No flight can make it at all (only shown until something's picked).
          const tight =
            !pick &&
            windowTooShort({
              ...l,
              latestArrive: l.mustArrive ?? l.latestArrive,
            });
          const fromStop =
            l.from.kind === "stop"
              ? t.stops.find(
                  (x) =>
                    x.interviewId ===
                    (l.from as { interviewId: string }).interviewId,
                )
              : null;
          const problem = pick ? pickProblem(pick.offer, l, fromStop) : null;
          const noCar = carless.get(l.key);
          const to =
            l.to.kind === "stop" ? labels.get(l.to.interviewId) : "Home";
          const from =
            l.from.kind === "stop" ? labels.get(l.from.interviewId) : "Home";
          // After each arrival leg, the interview's own day.
          const stop =
            l.to.kind === "stop"
              ? t.stops.find(
                  (x) =>
                    x.interviewId ===
                    (l.to as { interviewId: string }).interviewId,
                )
              : null;
          // Free days between two stops on this trip: they're staying on the road, and can switch back.
          const gap =
            l.from.kind === "stop" && stop
              ? s.plan.gaps.find(
                  (g) =>
                    g.interviewId === stop.interviewId &&
                    (g.freeDays > 0 || !g.automatic),
                )
              : undefined;
          return (
            <Fragment key={l.key}>
              {gap && (
                <li className="flex flex-wrap items-center gap-2 border-t bg-muted/40 px-6 py-2.5 text-sm text-muted-foreground">
                  <span className="flex-1">
                    {gap.freeDays > 0
                      ? `${gap.freeDays} free day${gap.freeDays > 1 ? "s" : ""} before ${to}: `
                      : `Before ${to}: `}
                    staying on the road{gap.automatic ? " (automatic)" : ""}.
                  </span>
                  <GapButton
                    interviewId={gap.interviewId}
                    value={false}
                    undo={gap.automatic ? null : true}
                    label="Go home instead"
                  />
                  {!gap.automatic && (
                    <GapButton
                      interviewId={gap.interviewId}
                      value={null}
                      undo={true}
                      label="Back to automatic"
                    />
                  )}
                </li>
              )}
              <li className="border-t px-6 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                    {l.mode === "fly" ? (
                      <Plane className="size-4" aria-hidden />
                    ) : (
                      <Car className="size-4" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {l.mode === "fly"
                        ? `${pick?.offer.from ?? l.fromAirport ?? "?"} → ${pick?.offer.to ?? l.toAirport ?? "?"}`
                        : `Drive ${from} → ${to}`}
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        ·{" "}
                        {pick
                          ? fmtDay(pick.offer.departLocal.slice(0, 10))
                          : `${fmtDay(l.date)} · leave after ${fmtTime(l.earliestDepart)}, land by ${fmtTime(l.mustArrive ?? l.latestArrive)}${
                              (l.mustArrive ?? l.latestArrive).slice(0, 10) !==
                              l.date
                                ? ` ${fmtDay((l.mustArrive ?? l.latestArrive).slice(0, 10))}`
                                : ""
                            }`}
                      </span>
                    </p>
                    {pick ? (
                      <p className="text-sm text-muted-foreground">
                        {pick.offer.airlineName}{" "}
                        {pick.offer.segments
                          .map((x) => x.flightNumber)
                          .join(" + ")}{" "}
                        · {fmtTime(pick.offer.departLocal)} –{" "}
                        {fmtTime(pick.offer.arriveLocal)}
                        {pick.offer.arriveLocal.slice(0, 10) !==
                          pick.offer.departLocal.slice(0, 10) &&
                          ` ${fmtDay(pick.offer.arriveLocal.slice(0, 10))}`}{" "}
                        ·{" "}
                        {pick.offer.stops
                          ? `${pick.offer.stops} stop`
                          : "nonstop"}
                        {pick.offer.durationMin > 0 &&
                          ` · ${formatDuration(pick.offer.durationMin)}`}
                      </p>
                    ) : l.mode === "drive" && l.driveHours != null ? (
                      <p className="text-sm text-muted-foreground">
                        About {fmtHours(l.driveHours)}
                      </p>
                    ) : null}
                    {noCar && l.miles != null && l.driveHours != null && (
                      <p className="mt-1 text-sm">
                        <span className="text-muted-foreground">
                          You flew in, so no car with you:{" "}
                        </span>
                        rideshare about{" "}
                        {money(
                          rideshareEstimate(l.miles * 1.25, l.driveHours * 60)
                            .low,
                        )}
                        –
                        {money(
                          rideshareEstimate(l.miles * 1.25, l.driveHours * 60)
                            .high,
                        )}
                        {carRentalUrl(noCar) && (
                          <>
                            {" "}
                            or{" "}
                            <a
                              href={carRentalUrl(noCar)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-chart-1 hover:underline"
                            >
                              rent a car at {noCar.pickup}
                              {noCar.dropoff && noCar.dropoff !== noCar.pickup
                                ? `, return at ${noCar.dropoff}`
                                : ""}
                            </a>
                          </>
                        )}
                        .
                      </p>
                    )}
                  </div>
                  {tight && (
                    <Badge variant="warning">
                      <TriangleAlert aria-hidden /> No flight makes it
                    </Badge>
                  )}
                  {pick?.problem && (
                    <Badge variant="warning" title={pick.problem}>
                      <TriangleAlert aria-hidden /> Booking problem
                    </Badge>
                  )}
                  {problem && pick?.riskAccepted && (
                    <Badge variant="quiet">
                      {problem.kind === "late"
                        ? `Tight: lands ${fmtTime(pick.offer.arriveLocal)}`
                        : `Tight: leaves ${fmtTime(pick.offer.departLocal)}`}
                    </Badge>
                  )}
                  {problem && !pick?.riskAccepted && (
                    <Badge variant="warning">
                      <TriangleAlert aria-hidden />{" "}
                      {problem.kind === "late"
                        ? `Lands after ${fmtTime(problem.by)}`
                        : `Leaves before ${from} ends`}
                    </Badge>
                  )}
                  {pick && (
                    <Badge
                      variant={pick.status === "booked" ? "success" : "info"}
                    >
                      {pick.status === "booked" ? "Booked" : "Picked"}
                    </Badge>
                  )}
                  {pick && (
                    <span className="text-lg font-light tabular-nums">
                      {money(pick.paidPrice ?? pick.offer.price)}
                    </span>
                  )}
                  {l.mode === "fly" && l.fromAirport && l.toAirport && (
                    <Link
                      href={`/trips/leg?key=${encodeURIComponent(l.key)}`}
                      className={buttonVariants({
                        variant: pick ? "outline" : "default",
                        size: "sm",
                        className: "rounded-full",
                      })}
                    >
                      {pick ? "Change" : "Pick a flight"}
                    </Link>
                  )}
                </div>
                {stop && (
                  <p className="mt-2 ml-11 rounded-xl bg-muted px-3 py-2 text-sm">
                    <Link
                      href={`/interviews/${stop.interviewId}`}
                      className="font-medium hover:underline"
                    >
                      {labels.get(stop.interviewId)}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {fmtRange(stop.firstDate, stop.lastDate)} · free from{" "}
                      {fmtTime(stop.freeFrom)}
                    </span>
                  </p>
                )}
                {stop &&
                  stays
                    .filter((x) => x.interviewId === stop.interviewId)
                    .map((x) => {
                      const hp = s.hotelPicks.get(x.key);
                      return (
                        <div
                          key={x.key}
                          className="mt-2 ml-11 flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm"
                        >
                          <BedDouble
                            className="size-4 text-muted-foreground"
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1">
                            {hp ? (
                              <span className="font-medium">
                                {hp.hotel.name}
                              </span>
                            ) : (
                              <span className="font-medium">Hotel</span>
                            )}
                            <span className="text-muted-foreground">
                              {" "}
                              · {fmtDay(hp?.checkIn ?? x.checkIn)} →{" "}
                              {fmtDay(hp?.checkOut ?? x.checkOut)} · {x.nights}{" "}
                              night{x.nights > 1 ? "s" : ""} needed
                              {hp?.hotel.provider === "own"
                                ? " · $0"
                                : hp?.hotel.nightly != null &&
                                  ` · ${money(hp.hotel.nightly)}/night`}
                            </span>
                          </span>
                          {hp &&
                            (hp.checkIn !== x.checkIn ||
                              hp.checkOut !== x.checkOut) && (
                              <Badge variant="warning">
                                <TriangleAlert aria-hidden /> Your flights need{" "}
                                {fmtDay(x.checkIn)} → {fmtDay(x.checkOut)}
                              </Badge>
                            )}
                          {hp?.problem && (
                            <Badge variant="warning" title={hp.problem}>
                              <TriangleAlert aria-hidden /> Booking problem
                            </Badge>
                          )}
                          {hp && hp.hotel.provider !== "own" && (
                            <Badge
                              variant={
                                hp.status === "booked" ? "success" : "info"
                              }
                            >
                              {hp.status === "booked" ? "Booked" : "Picked"}
                            </Badge>
                          )}
                          <Link
                            href={`/trips/stay?key=${encodeURIComponent(x.key)}`}
                            className={buttonVariants({
                              variant: hp ? "outline" : "default",
                              size: "sm",
                              className: "rounded-full",
                            })}
                          >
                            {hp ? "Change" : "Pick a hotel"}
                          </Link>
                        </div>
                      );
                    })}
              </li>
            </Fragment>
          );
        })}
      </ol>
      {flown.length > 0 && (
        <RentalCard
          interviewId={t.stops[0].interviewId}
          rental={rental}
          defaults={rentalDefaults}
          compareUrl={carRentalUrl({
            pickup: rentalDefaults.pickup || null,
            dropoff: rentalDefaults.dropoff || null,
            from: rentalDefaults.pickupDate,
            until: rentalDefaults.dropoffDate,
          })}
          needed={carlessList.length > 0}
        />
      )}
    </Card>
  );
}
