// Things in the plan worth a look: overlapping interviews, legs too short to fly, costly gaps, interviews we can't
// place, and picks that no longer match the plan. Pure.
//
// Interview dates are fixed: nothing here ever suggests moving one or leaving an interview early. Fixes are always
// in the travel (an overnight flight, the next morning, another airport) or, for an optional dinner, skipping it.
import { airportByCode } from "./geo";
import { fitsWindow, windowTooShort, type Leg, type Plan } from "./itinerary";
import type { Stay } from "./stays";

export type Issue = {
  kind: "conflict" | "red-eye" | "too-tight" | "gap" | "no-location" | "pick-mismatch" | "orphan-pick";
  title: string;
  detail: string;
  href: string;
  /** For gaps: the interview whose continueFromPrevious would change. */
  interviewId?: string;
};

/** What's been picked, for checking picks against the plan. Keys are leg keys and stay keys. */
export type Picks = {
  flights: Map<string, { status: string; offer: { departLocal: string; arriveLocal: string; from: string; to: string; airlineName?: string; segments?: { flightNumber: string }[] } }>;
  hotels: Map<string, { status: string; checkIn: string; checkOut: string; hotel: { name: string } }>;
  stays: Stay[];
};

export const ISSUE_LABEL: Record<Issue["kind"], string> = {
  conflict: "Overlap",
  "red-eye": "Red-eye",
  "too-tight": "Too tight",
  gap: "Stay out?",
  "no-location": "Location",
  "pick-mismatch": "Check flight",
  "orphan-pick": "Not in plan",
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
      if (leg.mode !== "fly") continue;
      // Can't land by the night-before target: fine if a late or overnight flight still makes the hard deadline.
      if (!windowTooShort(leg)) continue;
      const hardTooShort = windowTooShort({ ...leg, latestArrive: leg.mustArrive ?? leg.latestArrive });
      if (leg.from.kind === "stop" && leg.to.kind === "stop" && overlapping(leg.from.interviewId, leg.to.interviewId)) continue;
      const from = leg.from.kind === "stop" ? label(leg.from.interviewId, leg.fromLabel) : "Home";
      const to = leg.to.kind === "stop" ? label(leg.to.interviewId, leg.toLabel) : "home";
      const due = leg.mustArrive ?? leg.latestArrive;
      out.push({
        kind: hardTooShort ? "too-tight" : "red-eye",
        title: `${from} → ${to}`,
        detail: hardTooShort
          ? tooTightDetail(leg, to)
          : `Free ${fmtTime(leg.earliestDepart)} ${day(leg.earliestDepart.slice(0, 10))}: nothing lands at ${to} that night. A late or overnight flight still works if it lands by ${fmtTime(due)} ${day(due.slice(0, 10))}.`,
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

/**
 * Picks the plan has moved away from: a flight that no longer fits its leg (times or airports changed), and
 * flights or hotels saved under a leg or stay that no longer exists (an interview added, removed or moved to
 * another trip). Booked ones matter most: those need changing with the airline or hotel.
 */
export function pickIssues(plan: Plan, picks: Picks): Issue[] {
  const out: Issue[] = [];
  const legs = new Map(plan.trips.flatMap((t) => t.legs).map((l) => [l.key, l]));
  for (const [key, p] of picks.flights) {
    const leg = legs.get(key);
    const booked = p.status === "booked";
    if (!leg || leg.mode !== "fly") {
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
    const airportsMoved = p.offer.from !== leg.fromAirport || p.offer.to !== leg.toAirport;
    if (airportsMoved || !fitsWindow(p.offer, leg))
      out.push({
        kind: "pick-mismatch",
        title: flightName(p.offer),
        detail: airportsMoved
          ? `This leg now flies ${leg.fromAirport} → ${leg.toAirport}.${booked ? " You've booked it, so check with the airline." : " Pick again."}`
          : `It no longer fits the leg: leave after ${fmtTime(leg.earliestDepart)} ${day(leg.date)}, land by ${fmtTime(leg.mustArrive ?? leg.latestArrive)} ${day((leg.mustArrive ?? leg.latestArrive).slice(0, 10))}.${booked ? " You've booked it, so check with the airline." : " Pick again."}`,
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
