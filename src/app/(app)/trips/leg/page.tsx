import Link from "next/link";
import { notFound } from "next/navigation";
import { Bus, Car, CarTaxiFront, ExternalLink, Info } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap, type MapPoint, type MapRoute } from "@/components/map/SeasonMap";
import { MapLegend } from "@/components/map/MapLegend";
import { seasonPlan, shortName } from "@/lib/data";
import { searchFlights } from "@/lib/flights";
import { formatDuration, type FlightSearchResult } from "@/lib/flights/types";
import { groundOptions, hasGoogleMaps, type GroundOption } from "@/lib/google/maps";
import { airportByCode, nearbyAirports } from "@/lib/geo";
import { addDays, addMinutes, daysBetween, flightClockMinutes, landingSlack, LAND_BEFORE_MIN, missedOptional, pickProblem, rankOffers, windowTooShort, type Stop } from "@/lib/itinerary";
import { localToInstant, tzForState } from "@/lib/timezones";
import { AIRLINE_NAME, LOUNGE_SITES, NETWORK_LABEL, reachable, reachNote } from "@/lib/cards/catalog";
import { fmtDay, fmtTime, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UsageLimitError } from "@/lib/usage";
import { PickButton, PickControls, RiskButton } from "./FlightButtons";
import { BookedFlightForm } from "./BookedFlightForm";
import { PaidPrice } from "@/components/PaidPrice";
import { BookingProblem } from "@/components/BookingProblem";
import { BUMP_TIPS, CARRIER_STATS_PERIOD, CARRIER_STATS_SOURCE, offerRisk, riskCost, type OfferRisk } from "@/lib/flights/risk";

const GROUND_ICON = { drive: Car, transit: Bus, rideshare: CarTaxiFront } as const;
const GROUND_LABEL = { drive: "Drive", transit: "Transit", rideshare: "Rideshare" } as const;

function GroundCard({ title, options }: { title: string; options: GroundOption[] }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{title}</p>
      <div className="grid gap-2">
        {options.map((o) => {
          const Icon = GROUND_ICON[o.mode];
          return (
            <a key={o.mode} href={o.mapsUrl} target="_blank" rel="noreferrer" className="rounded-2xl bg-muted px-3 py-2.5 text-sm hover:bg-accent">
              <span className="flex items-center gap-2 font-medium">
                <Icon className="size-4" aria-hidden /> {GROUND_LABEL[o.mode]}
                <span className="ml-auto font-normal">
                {o.minutes ? formatDuration(o.minutes) : "—"}
                {o.miles ? ` · ${o.miles} mi` : ""}
                {o.mode === "transit" && o.cost != null ? ` · ~${money(o.cost)}` : ""}
                </span>
              </span>
              {o.steps && o.steps.length > 0 && <span className="mt-0.5 block text-xs text-muted-foreground">{o.steps.map((x) => `${x.line} (${x.vehicle})`).join(" → ")}</span>}
              {o.costNote && <span className="mt-0.5 block text-xs text-muted-foreground">{o.costNote}</span>}
              {o.estimated && o.mode !== "transit" && <span className="mt-0.5 block text-xs text-muted-foreground">Estimate</span>}
            </a>
          );
        })}
      </div>
    </div>
  );
}

export default async function LegPage({ searchParams }: { searchParams: Promise<{ key?: string; from?: string; to?: string; all?: string; date?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const s = await seasonPlan(user.id);
  const leg = s.legs.find((l) => l.key === sp.key);
  if (!leg || !leg.fromAirport || !leg.toAirport) notFound();
  const trip = s.plan.trips[leg.tripIndex];
  const stopOf = (end: typeof leg.from): Stop | undefined => (end.kind === "stop" ? trip.stops.find((x) => x.interviewId === (end as { interviewId: string }).interviewId) : undefined);
  const fromStop = stopOf(leg.from);
  const toStop = stopOf(leg.to);
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const fromName = fromStop ? labels.get(fromStop.interviewId) : "Home";
  const toName = toStop ? labels.get(toStop.interviewId) : "Home";

  // Alternate airports near each end (e.g. SFO/SJC/OAK), chosen with ?from= / ?to=.
  const nearOrigin = nearbyAirports(airportByCode(leg.fromAirport)!, 4, 120);
  const nearDest = nearbyAirports(airportByCode(leg.toAirport)!, 4, 120);
  // One search covers every nearby airport at both ends (Google Flights takes several at once); the chips below
  // only filter the results. A chosen airport must be one of those offered.
  const chosen = (code: string | undefined, near: { iata: string }[]) => (code && near.some((a) => a.iata === code.toUpperCase()) ? code.toUpperCase() : null);
  const fromFilter = chosen(sp.from, nearOrigin);
  const toFilter = chosen(sp.to, nearDest);
  // Search another day (up to two either side), e.g. to fly home the evening before.
  const offset = (d: string) => daysBetween(leg.date, d);
  const day = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && Math.abs(offset(sp.date)) <= 2 ? sp.date : leg.date;
  const pickNow = s.picks.get(leg.key);
  // For the ground options and the map: the filtered airport, else the picked flight's, else the nearest.
  const origin = airportByCode(fromFilter ?? pickNow?.offer.from ?? leg.fromAirport)!;
  const dest = airportByCode(toFilter ?? pickNow?.offer.to ?? leg.toAirport)!;

  let result: FlightSearchResult | null = null;
  let error: "failed" | "limit" | null = null;
  try {
    result = await searchFlights(
      { from: nearOrigin.map((a) => a.iata).join(","), to: nearDest.map((a) => a.iata).join(","), date: day, cabin: s.profile.cabin as "economy", maxStops: s.profile.maxStops },
      user.id,
    );
  } catch (e) {
    if (e instanceof UsageLimitError) error = "limit";
    else {
      console.error("[flights] search failed", e);
      error = "failed";
    }
  }
  const inFilter = (o: { from: string; to: string }) => (!fromFilter || o.from === fromFilter) && (!toFilter || o.to === toFilter);
  // The estimated chance each flight is cancelled, bumped or misses a connection (shown, and a small ranking cost).
  const risks = new Map<string, OfferRisk>((result?.offers ?? []).map((o) => [o.id, offerRisk(o)]));
  const ranked = result
    ? rankOffers(
        result.offers.filter(inFilter),
        leg,
        s.profile.preferredAirlines,
        s.profile.avoidedAirlines,
        (o) => riskCost(risks.get(o.id)!),
        (o) => pickProblem(o, leg, fromStop) != null,
      )
    : [];
  const fitting = ranked.filter((o) => o.fits);
  const shown = sp.all ? ranked : fitting.length ? fitting : ranked.slice(0, 8);
  const hidden = ranked.length - shown.length;
  const countAt = (which: "from" | "to", code: string) => (result?.offers ?? []).filter((o) => o[which] === code).length;
  const pick = s.picks.get(leg.key);
  const pickIssue = pick ? pickProblem(pick.offer, leg, fromStop) : null;
  const slackMin = (p: { offer: { arriveLocal: string } }, l: typeof leg) => landingSlack(p.offer, l);
  const slack = pick ? slackMin(pick, leg) : null;
  // The least time between landing and an interview across every picked flight this season.
  const slacks = s.legs.flatMap((l) => (s.picks.get(l.key) ? [slackMin(s.picks.get(l.key)!, l)] : [])).filter((x): x is number => x != null);
  const tightest = slack != null && slacks.length > 1 && slack <= Math.min(...slacks);
  const due = leg.mustArrive ?? leg.latestArrive;
  // Too tight: nothing makes even the hard deadline. Overnight: nothing lands by the night-before target.
  const tight = leg.mode === "fly" && windowTooShort({ ...leg, latestArrive: due });

  // Ground: from the interview to the departure airport, and from the arrival airport to the next interview.
  const homeLoc = s.profile.homeLat != null && s.profile.homeLng != null ? { lat: s.profile.homeLat, lng: s.profile.homeLng } : null;
  const depTz = tzForState(fromStop?.state ?? airportByCode(origin.iata)?.state);
  const arrTz = tzForState(toStop?.state ?? airportByCode(dest.iata)?.state);
  // No pick yet: about when the soonest flight would land (not the 11:59 pm target).
  const soonest = flightClockMinutes(leg);
  const arriveLocal = pick?.offer.arriveLocal ?? (soonest != null ? addMinutes(leg.earliestDepart, soonest + 60) : leg.latestArrive);
  const [groundOut, groundIn] = await Promise.all([
    (fromStop?.location ?? (leg.from.kind === "home" ? homeLoc : null))
      ? groundOptions(fromStop?.location ?? homeLoc!, origin, { arrive: localToInstant(pick?.offer.departLocal ?? leg.earliestDepart, depTz) }).catch(() => null)
      : null,
    (toStop?.location ?? (leg.to.kind === "home" ? homeLoc : null))
      ? groundOptions(dest, toStop?.location ?? homeLoc!, { depart: localToInstant(arriveLocal, arrTz) }).catch(() => null)
      : null,
  ]);

  // Map: the interview(s) at each end, the two airports, the flight, and the drives to and from the airports.
  const fromLoc = fromStop?.location ?? (leg.from.kind === "home" ? homeLoc : null);
  const toLoc = toStop?.location ?? (leg.to.kind === "home" ? homeLoc : null);
  const focusStop = toStop ?? fromStop;
  const endPoint = (stop: Stop | undefined, loc: typeof fromLoc, id: string): MapPoint[] =>
    !loc
      ? []
      : stop
        ? [{ id, kind: "interview", focus: stop === focusStop, label: labels.get(stop.interviewId) ?? "Interview", sub: "Interview site", href: `/interviews/${stop.interviewId}`, ...loc }]
        : [{ id, kind: "home", label: "Home base", ...loc }];
  const mapPoints: MapPoint[] = [
    ...endPoint(fromStop, fromLoc, "from"),
    ...endPoint(toStop, toLoc, "to"),
    { id: `ap-${origin.iata}`, kind: "airport", label: `${origin.iata} · ${origin.name}`, lat: origin.lat, lng: origin.lng },
    { id: `ap-${dest.iata}`, kind: "airport", label: `${dest.iata} · ${dest.name}`, lat: dest.lat, lng: dest.lng },
  ];
  const mapRoutes: MapRoute[] = [
    ...(fromLoc ? [{ from: fromLoc, to: origin, mode: "drive" as const }] : []),
    { from: origin, to: dest, mode: "fly", highlight: true },
    ...(toLoc ? [{ from: dest, to: toLoc, mode: "drive" as const }] : []),
  ];

  const lounges = LOUNGE_SITES.filter((x) => x.airport === origin.iata);
  // Filter chips: "Any" or one airport at that end; the other end's filter and "show all" carry over.
  const airportChip = (code: string | null, which: "from" | "to") => {
    const next = { from: which === "from" ? code : fromFilter, to: which === "to" ? code : toFilter };
    const q = new URLSearchParams({ key: leg.key, ...(next.from ? { from: next.from } : {}), ...(next.to ? { to: next.to } : {}), ...(sp.all ? { all: "1" } : {}), ...(day !== leg.date ? { date: day } : {}) });
    const selected = (which === "from" ? fromFilter : toFilter) === code;
    const n = code ? countAt(which, code) : null;
    return (
      <Link
        key={code ?? "any"}
        href={`/trips/leg?${q}`}
        className={cn("rounded-full border px-3 py-1 text-sm", selected ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
        aria-current={selected ? "true" : undefined}
      >
        {code ?? "Any"}
        {n != null && result && !result.sample && <span className="ml-1 opacity-70">{n}</span>}
      </Link>
    );
  };

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <Link href="/trips">Trips</Link> <span aria-hidden>/</span> <Link href={`/trips/${trip.stops[0].interviewId}`}>Trip {leg.tripIndex + 1}</Link> <span aria-hidden>/</span>{" "}
        <span className="text-foreground">Flight</span>
      </nav>
      <div>
        <p className="text-sm text-muted-foreground">
          {fromName} → {toName} · {fmtDay(pick ? pick.offer.departLocal.slice(0, 10) : leg.date)}
        </p>
        <h1 className="mt-1 text-3xl font-normal tracking-tight">
          {origin.city} ({origin.iata}) → {dest.city} ({dest.iata})
        </h1>
      </div>

      <section className="hero-wash flex flex-wrap gap-6 rounded-3xl border p-5 text-sm">
        <div>
          <p className="text-muted-foreground">Leave after</p>
          <p className="text-2xl font-light">{fmtTime(leg.earliestDepart)}</p>
          <p className="text-muted-foreground">
            {fromStop ? `${fmtDay(leg.earliestDepart.slice(0, 10))}, after ${fromName}${fromStop.freeFromSkippingSocial && leg.earliestDepart === fromStop.freeFromSkippingSocial ? " (skipping its optional events)" : ""}, plus 2 h to the airport` : fmtDay(leg.earliestDepart)}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Land by</p>
          <p className="text-2xl font-light">{fmtTime(due)}</p>
          <p className="text-muted-foreground">
            {toStop
              ? !toStop.mustArriveTimed
                ? `${fmtDay(due.slice(0, 10))}: ${toName}'s ${toStop.mustArriveFor === "tour" ? "tour" : "first event"} has no time yet`
                : `${fmtDay(due.slice(0, 10))}, ${LAND_BEFORE_MIN} min before ${toName}'s ${({ interview: "interview", social: "dinner", tour: "tour", second_look: "second look", other: "first event" } as const)[toStop.mustArriveFor]}`
              : leg.homeFor
                ? `${fmtDay(due.slice(0, 10))}, in time to drive to ${labels.get(leg.homeFor)}`
                : "Home the same day"}
          </p>
        </div>
        {tight && (
          <p role="alert" className="flex max-w-md items-start gap-2 rounded-2xl bg-card p-3 text-status-warning-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            No flight is fast enough to land in time. Check the earliest departures and other nearby airports, or drive if it&apos;s close.
          </p>
        )}
      </section>

      <div className="space-y-2">
        <SeasonMap points={mapPoints} routes={mapRoutes} height={300} />
        <MapLegend
          items={[
            ...(focusStop ? ([["focus", `${labels.get(focusStop.interviewId)} (interview)`]] as const) : []),
            ...(fromStop && toStop ? ([["interview", `${labels.get(fromStop.interviewId)}`]] as const) : []),
            ...(leg.from.kind === "home" || leg.to.kind === "home" ? ([["home", "Home base"]] as const) : []),
            ["airport", `Airports (${origin.iata}, ${dest.iata})`],
          ]}
        />
      </div>

      {pick && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">Your pick</CardTitle>
            <CardAction>
              <Badge variant={pick.status === "booked" ? "success" : "info"}>{pick.status === "booked" ? "Booked" : "Tentative"}</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            <div className="flex-1">
              <p className="text-lg">
                {fmtDay(pick.offer.departLocal)} · {fmtTime(pick.offer.departLocal)} → {fmtTime(pick.offer.arriveLocal)}
                {pick.offer.arriveLocal.slice(0, 10) !== pick.offer.departLocal.slice(0, 10) && ` ${fmtDay(pick.offer.arriveLocal)}`} · {money(pick.paidPrice ?? pick.offer.price)}
                {pick.paidPrice != null && <span className="ml-1 text-sm text-muted-foreground">paid</span>}
              </p>
              <p className="text-sm text-muted-foreground">
                {pick.offer.airlineName} {pick.offer.segments.map((x) => x.flightNumber).join(" + ")} · {pick.offer.from} → {pick.offer.to}
                {pick.offer.provider === "manual" && " · entered by you"}
                {pick.paidPrice != null && pick.offer.provider !== "manual" && pick.paidPrice !== pick.offer.price && ` · searched at ${money(pick.offer.price)}`}
              </p>
            </div>
            <PickControls legKey={leg.key} booked={pick.status === "booked"} />
            {pickIssue && (
              <div className={cn("flex basis-full flex-wrap items-center gap-3 rounded-2xl p-3 text-sm", pick.riskAccepted ? "bg-muted" : "bg-status-warning/50 text-status-warning-foreground")}>
                <span className="flex-1">
                  {pickIssue.kind === "late"
                    ? slack != null && slack > 0
                      ? `Lands ${slack} min before ${toName}'s ${toStop?.mustArriveFor === "interview" ? "interview" : "first event"} starts, under the ${LAND_BEFORE_MIN} min the plan allows.`
                      : `Lands after ${fmtTime(pickIssue.by)}, the time the plan needs you there by.`
                    : `Leaves before ${fromName} is over (about ${fmtTime(pickIssue.until)}).`}
                  {pick.riskAccepted ? " You're taking it anyway, so it isn't flagged." : " If it's the only way to make both, you can keep it."}
                  {tightest && " The tightest turnaround of your season."}
                  {fitting.length > 0
                    ? ` ${fitting.length} flight${fitting.length > 1 ? "s" : ""} in this search ${fitting.length > 1 ? "make" : "makes"} it with time to spare: see below.`
                    : " Nothing in this search does better; check other days and airports above."}
                </span>
                <RiskButton legKey={leg.key} accepted={pick.riskAccepted} />
              </div>
            )}
            <BookingProblem kind="flight" pickKey={leg.key} problem={pick.problem} />
            <div className="basis-full">
              <PaidPrice kind="flight" pickKey={leg.key} paid={pick.paidPrice} quoted={pick.offer.price} />
            </div>
          </CardContent>
        </Card>
      )}

      <BookedFlightForm legKey={leg.key} from={origin.iata} to={dest.iata} date={leg.date} />

      <div className="flex flex-wrap items-start gap-5">
        <Card className="min-w-0 flex-[999_1_36rem] gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">
              {shown.length} flight{shown.length === 1 ? "" : "s"}
              {!sp.all && fitting.length > 0 ? " that make it" : ""}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <span className="flex w-full flex-wrap items-center gap-2">
                {[-1, 0, 1].map((n) => {
                  const d = addDays(leg.date, n);
                  const q = new URLSearchParams({ key: leg.key, ...(fromFilter ? { from: fromFilter } : {}), ...(toFilter ? { to: toFilter } : {}), ...(n ? { date: d } : {}) });
                  return (
                    <Link
                      key={n}
                      href={`/trips/leg?${q}`}
                      className={cn("rounded-full border px-3 py-1 text-sm", d === day ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
                      aria-current={d === day ? "true" : undefined}
                    >
                      {fmtDay(d)}
                    </Link>
                  );
                })}
              </span>
              From {airportChip(null, "from")}
              {nearOrigin.map((a) => airportChip(a.iata, "from"))} to {airportChip(null, "to")}
              {nearDest.map((a) => airportChip(a.iata, "to"))}
            </CardDescription>
            <CardAction>
              <Link
                href={`/trips/leg?${new URLSearchParams({ key: leg.key, ...(fromFilter ? { from: fromFilter } : {}), ...(toFilter ? { to: toFilter } : {}), ...(sp.all ? {} : { all: "1" }), ...(day !== leg.date ? { date: day } : {}) })}`}
                className="text-sm underline"
              >
                {sp.all ? "Only ones that make it" : hidden > 0 ? `Show all (${hidden} more that land late or leave mid-interview)` : "Show all"}
              </Link>
            </CardAction>
          </CardHeader>
          {result?.sample && (
            <p className="border-t bg-status-warning/50 px-6 py-2 text-sm text-status-warning-foreground">Sample fares for trying the app. Add a SerpApi key for real Google Flights results.</p>
          )}
          {error === "failed" && <p className="border-t px-6 py-4 text-sm text-destructive">The flight search didn&apos;t answer. Try again in a minute, or use the links below.</p>}
          {error === "limit" && <p className="border-t px-6 py-4 text-sm text-destructive">You&apos;ve reached today&apos;s limit of new flight searches. Searches you&apos;ve already run still work; use the links below for anything else.</p>}
          <ul>
            {shown.map((o) => (
              <li key={o.id} className={cn("flex flex-wrap items-center gap-4 border-t px-6 py-3.5", !o.fits && "bg-muted/40")}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-lg">
                      {fmtTime(o.departLocal)} → {fmtTime(o.arriveLocal)}
                      {o.arriveLocal.slice(0, 10) > o.departLocal.slice(0, 10) && <sup className="text-xs text-muted-foreground"> +1</sup>}
                    </span>
                    {(() => {
                      const p = pickProblem(o, leg, fromStop);
                      return p && <Badge variant="warning">{p.kind === "late" ? `Lands after ${fmtTime(p.by)}` : `Leaves before ${fromName} ends`}</Badge>;
                    })()}
                    {s.profile.preferredAirlines.includes(o.airline) && <Badge variant="info">Preferred</Badge>}
                    {s.profile.avoidedAirlines.includes(o.airline) && <Badge variant="quiet">Avoiding</Badge>}
                    {missedOptional(o, leg).map((e) => (
                        <Badge key={e.start} variant="warning">
                          Misses the {e.kind === "social" ? "dinner" : e.kind === "tour" ? "tour" : e.kind === "second_look" ? "second look" : "event"} {fmtDay(e.start.slice(0, 10))} {fmtTime(e.start.slice(11))}
                        </Badge>
                      ))}
                    {(() => {
                      const hc = risks.get(o.id)?.highCancel;
                      return hc ? (
                        <Badge variant="warning">
                          {AIRLINE_NAME[hc.airline] ?? hc.airline} cancels {hc.cancelPct}% of flights
                        </Badge>
                      ) : null;
                    })()}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {o.airlineName} · {o.segments.map((x) => x.flightNumber).join(" + ")} · {o.stops ? `${o.stops} stop (${o.segments.slice(0, -1).map((x) => x.to).join(", ")})` : "nonstop"} · {formatDuration(o.durationMin)}
                    {o.checkedBagsIncluded ? ` · ${o.checkedBagsIncluded} bag included` : ""}
                  </p>
                  {risks.get(o.id) && (
                    <p className="text-xs text-muted-foreground">~{risks.get(o.id)!.disruptPct}% estimated chance of a cancellation, bump or missed connection</p>
                  )}
                </div>
                <span className="text-xl font-light tabular-nums">{money(o.price)}</span>
                <PickButton legKey={leg.key} offer={o} current={pick?.offer.id === o.id} />
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap gap-3 border-t px-6 py-3 text-sm text-muted-foreground">
            Book on the airline&apos;s site to earn miles and card points. Compare:
            {result?.links.map((l) => (
              <a key={l.label} href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                {l.label} <ExternalLink className="size-3" aria-hidden />
              </a>
            ))}
            <span>Southwest only sells on southwest.com.</span>
          </p>
        </Card>

        <aside className="min-w-0 flex-[1_1_20rem] space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Getting bumped or stranded</CardTitle>
              <CardDescription>
                Involuntary bumps are rare (well under 1 in 10,000 passengers). Cancellations and missed connections are what strand people; each
                flight shows the estimated chance of any of the three.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <ul className="list-disc space-y-1.5 pl-4">
                {BUMP_TIPS.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Airline rates: {CARRIER_STATS_SOURCE}, {CARRIER_STATS_PERIOD}. Connection odds are estimates.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Getting to and from the airport</CardTitle>
              {!hasGoogleMaps() && <CardDescription>Estimates. Add a Google Maps key for real drive and transit times.</CardDescription>}
            </CardHeader>
            <CardContent className="space-y-4">
              {groundOut && <GroundCard title={`${fromName} → ${origin.iata}`} options={groundOut} />}
              {groundIn && <GroundCard title={`${dest.iata} → ${toName}`} options={groundIn} />}
              {!groundOut && !groundIn && <p className="text-sm text-muted-foreground">Set locations to see ground options.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Lounges at {origin.iata}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {lounges.length ? (
                <ul className="space-y-1.5">
                  {lounges.map((x) => {
                    const ok = pick ? reachable(x, pick.offer.airline) : null;
                    return (
                      <li key={`${x.network}-${x.where ?? ""}`}>
                        <span className={cn(ok === false && "text-muted-foreground line-through")}>{NETWORK_LABEL[x.network]}</span>
                        <span className="text-muted-foreground">
                          {x.where ? ` · ${x.where}` : ""} · {reachNote(x)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-muted-foreground">No card or airline lounges we know of here.</p>
              )}
              {pick && lounges.length > 0 && <p className="text-xs text-muted-foreground">Crossed out: your picked flight can&apos;t reach it.</p>}
              <Link href="/cards" className="mt-2 inline-block font-medium text-chart-1 hover:underline">
                Which card gets you in →
              </Link>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
