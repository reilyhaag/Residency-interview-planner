import { airportByCode } from "./geo";
import type { MapPoint, MapRoute } from "@/components/map/types";
import { legNeedsLook } from "./itinerary";
import { interviewDay, shortName, type SeasonPlan } from "./data";

/** Map points and routes for a season (or one trip of it). */
export function seasonMapData(s: SeasonPlan, onlyTrip?: number): { points: MapPoint[]; routes: MapRoute[] } {
  const points: MapPoint[] = [];
  const home = s.profile.homeLat != null && s.profile.homeLng != null ? { lat: s.profile.homeLat, lng: s.profile.homeLng } : airportByCode(s.profile.homeAirport);
  if (home) points.push({ id: "home", kind: "home", label: "Home base", sub: s.profile.homeAirport ?? undefined, lat: home.lat, lng: home.lng });

  const locals = new Set(s.plan.local.map((l) => l.interviewId));
  const inTrip = onlyTrip != null ? new Set(s.plan.trips[onlyTrip]?.stops.map((x) => x.interviewId)) : null;
  for (const r of s.rows) {
    const lat = r.interview.lat ?? r.program.lat;
    const lng = r.interview.lng ?? r.program.lng;
    if (lat == null || lng == null || r.interview.status === "cancelled") continue;
    if (inTrip && !inTrip.has(r.interview.id)) continue;
    points.push({
      id: r.interview.id,
      kind: locals.has(r.interview.id) ? "local" : "interview",
      // On a one-trip map, every stop is what the map is about: big pins with names.
      focus: inTrip != null,
      label: shortName(r.program),
      sub: interviewDay(r.events)?.date,
      href: `/interviews/${r.interview.id}`,
      lat,
      lng,
    });
  }

  const routes: MapRoute[] = [];
  const at = (code: string | null) => airportByCode(code);
  s.plan.trips.forEach((t, i) => {
    if (onlyTrip != null && i !== onlyTrip) return;
    for (const leg of t.legs) {
      // The picked flight's airports when there is one.
      const pick = s.picks.get(leg.key);
      const a = leg.mode === "fly" ? at(pick?.offer.from ?? leg.fromAirport) : null;
      const b = leg.mode === "fly" ? at(pick?.offer.to ?? leg.toAirport) : null;
      const stopLoc = (end: typeof leg.from) => {
        if (end.kind === "home") return home ?? null;
        const st = t.stops.find((x) => x.interviewId === end.interviewId);
        return st?.location ?? null;
      };
      const from = a ?? stopLoc(leg.from);
      const to = b ?? stopLoc(leg.to);
      if (from && to) routes.push({ from, to, mode: leg.mode, highlight: onlyTrip != null, warn: legNeedsLook(leg, t.stops, pick?.offer) });
    }
  });
  if (home && onlyTrip == null)
    for (const l of s.plan.local) if (l.location) routes.push({ from: home, to: l.location, mode: "drive" });
  return { points, routes };
}
