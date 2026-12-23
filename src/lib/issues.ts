// Things in the plan worth a look: overlapping interviews, legs too short to fly, costly gaps, interviews we can't
// place, and picks that no longer match the plan. Pure.
//
// Interview dates are fixed: nothing here ever suggests moving one or leaving an interview early. Fixes are always
// in the travel (an overnight flight, the next morning, another airport) or, for an optional dinner, skipping it.
import { airportByCode, distanceKm } from "./geo";
import { LAND_BEFORE_MIN, pickProblem, windowTooShort, type Leg, type Plan } from "./itinerary";
import type { Stay } from "./stays";

export type Issue = {
  kind: "conflict" | "too-tight" | "gap" | "no-location" | "pick-mismatch" | "orphan-pick" | "booking-problem";
  title: string;
  detail: string;
  href: string;
  /** For gaps: the interview whose continueFromPrevious would change. */
  interviewId?: string;
};

/** What's been picked, for checking picks against the plan. Keys are leg keys and stay keys. */
export type Picks = {
  flights: Map<string, { status: string; riskAccepted?: boolean; problem?: string | null; offer: { departLocal: string; arriveLocal: string; from: string; to: string; airlineName?: string; segments?: { flightNumber: string }[] } }>;
  hotels: Map<string, { status: string; checkIn: string; checkOut: string; problem?: string | null; hotel: { name: string } }>;
  stays: Stay[];
};

export const ISSUE_LABEL: Record<Issue["kind"], string> = {
  conflict: "Overlap",
  "too-tight": "Too tight",
  gap: "Stay out?",
  "no-location": "Location",
  "pick-mismatch": "Check flight",
  "orphan-pick": "Not in plan",
  "booking-problem": "Booking problem",
};

const fmtTime = (local: string) => {
  const [h, m] = local.slice(11, 16).split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${m.toString().padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};
const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });


/** Advice for a leg no flight fits even by the hard deadline, without touching interview dates. */
function tooTightDetail(leg: Leg, to: string) {
  const due = leg.mustArrive ?? leg.latestArrive;
  return `You're free at ${fmtTime(leg.earliestDepart)} ${day(leg.earliestDepart.slice(0, 10))} and must land near ${to} by ${fmtTime(due)} ${day(due.slice(0, 10))}, and no flight is that fast. Check the earliest departures and other nearby airports, or drive if it's close.`;
}

export function findIssues(plan: Plan, labels: Map<string, string>, picks?: Picks): Issue[] {
  const out: Issue[] = [];
  const label = (id: string, fallback: string) => labels.get(id) ?? fallback;
  const allStops = [...plan.trips.flatMap((t) => t.stops), ...plan.local, ...plan.unplaced];
  const stopById = new Map(allStops.map((s) => [s.interviewId, s]));

  // Overlaps first: no travel plan fixes them.
  for (const c of plan.conflicts) {
    const a = stopById.get(c.a);
    const b = stopById.get(c.b);
    out.push({
      kind: "conflict",
      title: `${label(c.a, a?.programName ?? "Interview")} and ${label(c.b, b?.programName ?? "interview")}`,
      detail: `Both are in person on ${day(c.date)} and their times overlap, so you can't be at both. Check the times are right; if they are, choose which one to attend and mark the other cancelled.`,
      href: `/interviews/${c.b}`,
    });
  }
  const overlapping = (a: string, b: string) => plan.conflicts.some((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a));

  for (const trip of plan.trips)
    for (const leg of trip.legs) {
      // Only when no flight at all can make it; a picked flight is checked on its own below.
      if (leg.mode !== "fly" || picks?.flights.has(leg.key)) continue;
      if (!windowTooShort({ ...leg, latestArrive: leg.mustArrive ?? leg.latestArrive })) continue;
      if (leg.from.kind === "stop" && leg.to.kind === "stop" && overlapping(leg.from.interviewId, leg.to.interviewId)) continue;
      const from = leg.from.kind === "stop" ? label(leg.from.interviewId, leg.fromLabel) : "Home";
      const to = leg.to.kind === "stop" ? label(leg.to.interviewId, leg.toLabel) : "home";
      out.push({
        kind: "too-tight",
        title: `${from} → ${to}`,
        detail: tooTightDetail(leg, to),
        href: `/trips/leg?key=${encodeURIComponent(leg.key)}`,
      });
    }

  for (const u of plan.unplaced)
    out.push({
      kind: "no-location",
      title: label(u.interviewId, u.programName),
      detail: "We couldn't find where this is. Add the address so it can be routed.",
      href: `/interviews/${u.interviewId}`,
    });

  // Every stop in date order, flown or local, to find what came right before each gap.
  const ordered = [...plan.trips.flatMap((t) => t.stops), ...plan.local].sort((a, b) => a.firstDate.localeCompare(b.firstDate));
  for (const g of plan.gaps) {
    if (g.stayOnRoad || g.freeDays < 1 || g.freeDays > 2 || !g.automatic) continue;
    const i = ordered.findIndex((s) => s.interviewId === g.interviewId);
    const prev = ordered[i - 1];
    const next = ordered[i];
    // Only worth suggesting between two flown interviews in the same part of the country.
    if (!prev || !next || prev.drivable || next.drivable) continue;
    const a = airportByCode(prev.airport);
    const b = airportByCode(next.airport);
    if (!a || !b || Math.hypot(a.lat - b.lat, a.lng - b.lng) > 12) continue;
    const trip = plan.trips.find((t) => t.stops.some((s) => s.interviewId === g.interviewId));
    out.push({
      kind: "gap",
      title: `${label(prev.interviewId, prev.programName)} → ${label(next.interviewId, next.programName)}`,
      detail: `${g.freeDays} free day${g.freeDays > 1 ? "s" : ""} between, so you'd fly home and back. Staying out may cost less than two extra flights.`,
      href: trip ? `/trips/${trip.stops[0].interviewId}` : "/trips",
      interviewId: g.interviewId,
    });
  }

  if (picks) out.push(...pickIssues(plan, picks));
  return out;
}

const flightName = (o: { airlineName?: string; segments?: { flightNumber: string }[]; from: string; to: string; departLocal: string }) =>
  `${o.airlineName ?? ""} ${(o.segments ?? []).map((s) => s.flightNumber).join(" + ")} ${o.from}→${o.to} ${day(o.departLocal.slice(0, 10))}`.replace(/\s+/g, " ").trim();

type PickedOffer = { departLocal: string; from: string; to: string; segments?: { flightNumber: string }[] };
const sameFlight = (a: PickedOffer, b: PickedOffer) =>
  a.departLocal === b.departLocal && a.from === b.from && a.to === b.to && (a.segments ?? []).map((x) => x.flightNumber).join() === (b.segments ?? []).map((x) => x.flightNumber).join();
const near = (code: string, other: string | null) => {
  const a = airportByCode(code);
  const b = airportByCode(other);
  return !!a && !!b && distanceKm(a, b) <= 200;
};

/**
 * Where a flight saved under a leg the plan no longer has belongs now: "duplicate" when the same flight is already
 * picked on a current leg (entered twice), "fits" when it's the flight for a current leg with nothing picked (same
 * airports or nearby ones, within a day). Null when it doesn't belong anywhere.
 */
export function placeStrayFlight(offer: PickedOffer, legs: Leg[], picked: Map<string, { offer: PickedOffer }>): { kind: "duplicate" | "fits"; leg: Leg } | null {
  const flying = legs.filter((l) => l.mode === "fly");
  const dup = flying.find((l) => picked.has(l.key) && sameFlight(picked.get(l.key)!.offer, offer));
  if (dup) return { kind: "duplicate", leg: dup };
  const day = offer.departLocal.slice(0, 10);
  const fits = flying
    .filter((l) => !picked.has(l.key) && near(offer.from, l.fromAirport) && near(offer.to, l.toAirport) && Math.abs(Date.parse(l.date) - Date.parse(day)) <= 86_400_000)
    .sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(day)) - Math.abs(Date.parse(b.date) - Date.parse(day)))[0];
  return fits ? { kind: "fits", leg: fits } : null;
}

/**
 * Picks the plan has moved away from: a flight that no longer fits its leg (times or airports changed), and
 * flights or hotels saved under a leg or stay that no longer exists (an interview added, removed or moved to
 * another trip). Booked ones matter most: those need changing with the airline or hotel.
 */
export function pickIssues(plan: Plan, picks: Picks): Issue[] {
  const out: Issue[] = [];
  // Problems they flagged themselves (a payment that failed, a booking to confirm) come first, until they clear them.
  out.push(...bookingProblems(picks));
  const legs = new Map(plan.trips.flatMap((t) => t.legs).map((l) => [l.key, l]));
  const stops = new Map(plan.trips.flatMap((t) => t.stops).map((s) => [s.interviewId, s]));
  for (const [key, p] of picks.flights) {
    const leg = legs.get(key);
    const booked = p.status === "booked";
    if (!leg || leg.mode !== "fly") {
      const place = placeStrayFlight(p.offer, [...legs.values()], picks.flights);
      // The same flight is already on the plan (entered twice): nothing's wrong; the Trips page offers to tidy it.
      if (place?.kind === "duplicate") continue;
      if (place?.kind === "fits") {
        out.push({
          kind: "orphan-pick",
          title: flightName(p.offer),
          detail: `This is the flight for your ${place.leg.fromLabel.split(" (")[0]} → ${place.leg.toLabel.split(" (")[0]} leg. Move it there on the Trips page.`,
          href: "/trips#not-in-plan",
        });
        continue;
      }
      out.push({
        kind: "orphan-pick",
        title: flightName(p.offer),
        detail: booked
          ? "You booked this flight, but your plan no longer has this leg. Change or cancel it with the airline if you won't take it, then remove it here."
          : "This flight was picked for a leg your plan no longer has. Remove it, and pick again on the new legs.",
        href: "/trips#not-in-plan",
      });
      continue;
    }
    // Taking a tight flight on purpose: no warning (the leg shows how tight it is).
    const problem = p.riskAccepted ? null : pickProblem(p.offer, leg, leg.from.kind === "stop" ? stops.get(leg.from.interviewId) : null);
    if (problem)
      out.push({
        kind: "pick-mismatch",
        title: flightName(p.offer),
        detail:
          (problem.kind === "late"
            ? `It lands ${fmtTime(p.offer.arriveLocal)} ${day(p.offer.arriveLocal.slice(0, 10))}, after ${fmtTime(problem.by)} ${day(problem.by.slice(0, 10))} (${LAND_BEFORE_MIN} min before the interview).`
            : `It leaves ${fmtTime(p.offer.departLocal)} ${day(p.offer.departLocal.slice(0, 10))}, before the interview there ends (about ${fmtTime(problem.until)}).`) +
          (booked ? " You've booked it, so check with the airline." : ""),
        href: `/trips/leg?key=${encodeURIComponent(key)}`,
      });
  }
  const stayKeys = new Set(picks.stays.map((s) => s.key));
  for (const [key, h] of picks.hotels)
    if (!stayKeys.has(key))
      out.push({
        kind: "orphan-pick",
        title: `${h.hotel.name}, ${day(h.checkIn)}–${day(h.checkOut)}`,
        detail:
          h.status === "booked"
            ? "You booked this hotel, but your plan no longer has that stay. Change or cancel it with the hotel if you won't use it, then remove it here."
            : "This hotel was picked for a stay your plan no longer has. Remove it, and pick again for the new dates.",
        href: "/trips#not-in-plan",
      });
  return out;
}

/** Bookings they flagged as having a problem, with the note they wrote. */
export function bookingProblems(picks: Pick<Picks, "flights" | "hotels">): Issue[] {
  const out: Issue[] = [];
  for (const [key, h] of picks.hotels)
    if (h.problem)
      out.push({ kind: "booking-problem", title: `${h.hotel.name}, ${day(h.checkIn)}–${day(h.checkOut)}`, detail: h.problem, href: `/trips/stay?key=${encodeURIComponent(key)}` });
  for (const [key, p] of picks.flights)
    if (p.problem) out.push({ kind: "booking-problem", title: flightName(p.offer), detail: p.problem, href: `/trips/leg?key=${encodeURIComponent(key)}` });
  return out;
}
