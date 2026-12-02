// Things in the plan worth a look: legs too short to fly, costly gaps, interviews we can't place. Pure.
import { airportByCode } from "./geo";
import { windowTooShort, type Leg, type Plan } from "./itinerary";

export type Issue = {
  kind: "red-eye" | "too-tight" | "gap" | "no-location";
  title: string;
  detail: string;
  href: string;
  /** For gaps: the interview whose continueFromPrevious would change. */
  interviewId?: string;
};

const fmtTime = (local: string) => {
  const [h, m] = local.slice(11, 16).split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${m.toString().padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};
const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/**
 * A red-eye can save a leg between interviews on consecutive days (fly overnight, land the morning of the next
 * one), or one whose window already runs past midnight. Otherwise it's simply too tight.
 */
function overnightPossible(leg: Leg, nextDay: string | undefined) {
  const departDay = leg.earliestDepart.slice(0, 10);
  if (leg.latestArrive.slice(0, 10) > departDay) return true;
  return leg.from.kind === "stop" && leg.to.kind === "stop" && !!nextDay && nextDay > departDay;
}

export function findIssues(plan: Plan, labels: Map<string, string>): Issue[] {
  const out: Issue[] = [];
  for (const trip of plan.trips)
    for (const leg of trip.legs) {
      if (!windowTooShort(leg)) continue;
      const from = leg.from.kind === "stop" ? labels.get(leg.from.interviewId) ?? leg.fromLabel : "Home";
      const to = leg.to.kind === "stop" ? labels.get(leg.to.interviewId) ?? leg.toLabel : "home";
      const nextDay = leg.to.kind === "stop" ? trip.stops.find((x) => x.interviewId === (leg.to as { interviewId: string }).interviewId)?.firstDate : undefined;
      const red = overnightPossible(leg, nextDay);
      out.push({
        kind: red ? "red-eye" : "too-tight",
        title: `${from} → ${to}`,
        detail: red
          ? `Free ${fmtTime(leg.earliestDepart)} ${day(leg.earliestDepart.slice(0, 10))} and due at ${to} ${nextDay ? day(nextDay) : "the next morning"}. Only an overnight flight works, unless you can leave earlier.`
          : `You can leave ${fmtTime(leg.earliestDepart)} but need to arrive by ${fmtTime(leg.latestArrive)} local: no flight is that fast. Leave the earlier interview early, or ask to move a date.`,
        href: `/trips/leg?key=${encodeURIComponent(leg.key)}`,
      });
    }
  for (const u of plan.unplaced)
    out.push({
      kind: "no-location",
      title: labels.get(u.interviewId) ?? u.programName,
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
      title: `${labels.get(prev.interviewId) ?? prev.programName} → ${labels.get(next.interviewId) ?? next.programName}`,
      detail: `${g.freeDays} free day${g.freeDays > 1 ? "s" : ""} between, so you'd fly home and back. Staying out may cost less than two extra flights.`,
      href: trip ? `/trips/${trip.stops[0].interviewId}` : "/trips",
      interviewId: g.interviewId,
    });
  }
  return out;
}
