import Link from "next/link";
import { BedDouble, Car, Plane, TriangleAlert } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { picksOf, seasonPlan, shortName } from "@/lib/data";
import { seasonMapData } from "@/lib/map-data";
import { fmtDay, fmtHours, fmtRange, fmtTime, money } from "@/lib/format";
import { GapButton } from "./GapButton";
import { MovePickButton } from "./MovePickButton";
import { bookingProblems, placeStrayFlight } from "@/lib/issues";
import { HotelNightButton } from "./HotelNightButton";
import { TripCard } from "./TripCard";
import { RemovePickButton } from "./RemovePickButton";

export default async function TripsPage() {
  const user = await requireUser();
  const s = await seasonPlan(user.id);
  const labels = new Map(
    s.rows.map((r) => [r.interview.id, shortName(r.program)]),
  );
  const problems = bookingProblems(picksOf(s));
  const gapBefore = new Map(s.plan.gaps.map((g) => [g.interviewId, g]));
  const map = seasonMapData(s);
  // Picks saved under a leg or stay the plan no longer has (an interview added, removed or regrouped).
  const legKeys = new Set(
    s.legs.filter((l) => l.mode === "fly").map((l) => l.key),
  );
  const stayKeys = new Set(s.stays.map((x) => x.key));
  const strayFlights = [...s.picks.values()].filter(
    (p) => !legKeys.has(p.legKey),
  );
  const strayHotels = [...s.hotelPicks.values()].filter(
    (h) => !stayKeys.has(h.stayKey),
  );

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span>{" "}
        <span className="text-foreground">Trips</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-normal tracking-tight">Trips</h1>
        <p className="text-sm text-muted-foreground">
          <a
            href="/api/calendar"
            className="mr-3 font-medium text-chart-1 hover:underline"
          >
            Add to calendar (.ics)
          </a>
          From {s.profile.homeAirport ?? "home (not set)"} · drive anything
          under {fmtHours(s.profile.maxDriveHours)} ·{" "}
          <Link href="/settings" className="underline">
            change
          </Link>
        </p>
      </div>

      {problems.length > 0 && (
        <div
          role="alert"
          className="space-y-2 rounded-2xl bg-status-warning/50 p-4 text-sm text-status-warning-foreground"
        >
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4" aria-hidden />
            {problems.length === 1
              ? "A booking needs sorting out"
              : `${problems.length} bookings need sorting out`}
          </p>
          <ul className="space-y-1">
            {problems.map((p) => (
              <li key={p.href}>
                <Link href={p.href} className="font-medium underline">
                  {p.title}
                </Link>
                : {p.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!s.hasHome && (
        <Card>
          <CardContent>
            Set your{" "}
            <Link href="/settings" className="font-medium underline">
              home base
            </Link>{" "}
            to plan flights from home.
          </CardContent>
        </Card>
      )}

      <SeasonMap points={map.points} routes={map.routes} height={320} />

      {s.plan.trips.map((t) => {
        const first = t.stops[0];
        const gap = gapBefore.get(first.interviewId);
        return (
          <section
            key={t.index}
            id={`trip-${t.index + 1}`}
            className="scroll-mt-6 space-y-2"
          >
            {gap && gap.freeDays > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground">
                <span>
                  {gap.freeDays} free day{gap.freeDays > 1 ? "s" : ""} before{" "}
                  {labels.get(first.interviewId)}:{" "}
                  {gap.stayOnRoad ? "staying on the road" : "going home"}
                  {gap.automatic ? " (automatic)" : ""}.
                </span>
                {gap.automatic ? (
                  <GapButton
                    interviewId={first.interviewId}
                    value={!gap.stayOnRoad}
                    undo={null}
                    label={
                      gap.stayOnRoad
                        ? "Go home instead"
                        : "Stay on the road instead"
                    }
                  />
                ) : (
                  <GapButton
                    interviewId={first.interviewId}
                    value={null}
                    undo={gap.stayOnRoad}
                    label="Back to automatic"
                  />
                )}
              </div>
            )}
            <TripCard s={s} trip={t} labels={labels} />
          </section>
        );
      })}

      {(strayFlights.length > 0 || strayHotels.length > 0) && (
        <Card id="not-in-plan" className="scroll-mt-6 gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">
              Picks no longer in your plan
            </CardTitle>
          </CardHeader>
          <p className="px-6 pb-3 text-sm text-muted-foreground">
            Your interviews changed, so these flights and hotels don&apos;t
            match a leg or stay anymore. If you booked one you won&apos;t use,
            change or cancel it with the airline or hotel first.
          </p>
          <ul>
            {strayFlights.map((p) => {
              const place = placeStrayFlight(p.offer, s.legs, s.picks);
              const legName = place
                ? `${labels.get((place.leg.from as { interviewId?: string }).interviewId ?? "") ?? "Home"} → ${labels.get((place.leg.to as { interviewId?: string }).interviewId ?? "") ?? "Home"}`
                : "";
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 border-t px-6 py-3"
                >
                  <Plane className="size-4 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">
                      {p.offer.from} → {p.offer.to}
                    </span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {p.offer.airlineName}{" "}
                      {p.offer.segments.map((x) => x.flightNumber).join(" + ")}{" "}
                      · {fmtDay(p.offer.departLocal)}{" "}
                      {fmtTime(p.offer.departLocal)} ·{" "}
                      {money(p.paidPrice ?? p.offer.price)}
                    </span>
                  </span>
                  <Badge variant={p.status === "booked" ? "warning" : "info"}>
                    {p.status === "booked" ? "Booked" : "Picked"}
                  </Badge>
                  {place ? (
                    <>
                      <span className="basis-full text-sm text-muted-foreground sm:ml-7">
                        {place.kind === "duplicate"
                          ? `The same flight is already on your ${legName} leg: this is an extra copy.`
                          : `This is the flight for your ${legName} leg.`}
                      </span>
                      <MovePickButton
                        fromKey={p.legKey}
                        toKey={place.leg.key}
                        label={legName}
                        duplicate={place.kind === "duplicate"}
                      />
                    </>
                  ) : (
                    <RemovePickButton kind="flight" pickKey={p.legKey} />
                  )}
                </li>
              );
            })}
            {strayHotels.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center gap-3 border-t px-6 py-3"
              >
                <BedDouble
                  className="size-4 text-muted-foreground"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">{h.hotel.name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {fmtDay(h.checkIn)} → {fmtDay(h.checkOut)}
                  </span>
                </span>
                <Badge variant={h.status === "booked" ? "warning" : "info"}>
                  {h.status === "booked" ? "Booked" : "Picked"}
                </Badge>
                <RemovePickButton kind="hotel" pickKey={h.stayKey} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {s.plan.local.length > 0 && (
        <Card id="drives" className="scroll-mt-6 gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">Drives from home</CardTitle>
          </CardHeader>
          <ul>
            {s.plan.local.map((l) => (
              <li
                key={l.interviewId}
                className="flex flex-wrap items-center gap-3 border-t px-6 py-3"
              >
                <Car className="size-4 text-muted-foreground" aria-hidden />
                <Link
                  href={`/interviews/${l.interviewId}`}
                  className="font-medium hover:underline"
                >
                  {labels.get(l.interviewId)}
                </Link>
                <span className="flex-1 text-sm text-muted-foreground">
                  {fmtRange(l.firstDate, l.lastDate)}
                </span>
                <HotelNightButton
                  interviewId={l.interviewId}
                  on={!!l.hotelNightBefore}
                />
                {s.stays
                  .filter((x) => x.interviewId === l.interviewId)
                  .map((x) => {
                    const hp = s.hotelPicks.get(x.key);
                    return (
                      <span
                        key={x.key}
                        className="flex basis-full flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm sm:ml-7"
                      >
                        <BedDouble
                          className="size-4 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">
                            {hp ? hp.hotel.name : "Hotel the night before"}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            · {fmtDay(x.checkIn)} → {fmtDay(x.checkOut)}
                          </span>
                        </span>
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
                      </span>
                    );
                  })}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
