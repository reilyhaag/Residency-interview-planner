import type { FlightOffer, FlightSearch, FlightSegment } from "./types";
import { airportByCode, distanceKm } from "@/lib/geo";

/**
 * Made-up but plausible fares, so the app is usable before a Duffel token is set (and in tests).
 * Deterministic for a given search. Always labelled "sample" in the UI.
 */
const CARRIERS: [string, string, string[]][] = [
  ["DL", "Delta Air Lines", ["ATL", "DTW", "MSP", "SLC", "JFK", "LAX", "SEA", "BOS"]],
  ["UA", "United Airlines", ["ORD", "DEN", "IAH", "EWR", "SFO", "IAD", "LAX"]],
  ["AA", "American Airlines", ["DFW", "CLT", "ORD", "PHL", "MIA", "PHX", "DCA"]],
  ["WN", "Southwest Airlines", ["MDW", "DAL", "BWI", "DEN", "LAS", "HOU", "PHX"]],
  ["AS", "Alaska Airlines", ["SEA", "PDX", "SFO", "LAX"]],
  ["B6", "JetBlue", ["JFK", "BOS", "FLL"]],
];

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const pad = (n: number) => n.toString().padStart(2, "0");
function at(date: string, minutes: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMinutes(minutes);
  return `${d.toISOString().slice(0, 10)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Rough local-clock shift between two airports from longitude (15° per hour). */
const tzShift = (fromLng: number, toLng: number) => Math.round((toLng - fromLng) / 15) * 60;

export function sampleOffers(s: FlightSearch): FlightOffer[] {
  const a = airportByCode(s.from);
  const b = airportByCode(s.to);
  if (!a || !b || a.iata === b.iata) return [];
  const km = distanceKm(a, b);
  const shift = tzShift(a.lng, b.lng);
  const flyMin = Math.round(40 + km / 12.5); // taxi + ~750 km/h
  const seed = hash(`${s.from}${s.to}${s.date}`);
  const offers: FlightOffer[] = [];
  CARRIERS.forEach(([code, name, hubs], ci) => {
    if ((seed >> ci) % 3 === 0 && offers.length > 2) return; // not every airline flies every route
    const hub = hubs.find((h) => h !== a.iata && h !== b.iata) ?? hubs[0];
    const direct = a.large && b.large && (hubs.includes(a.iata) || hubs.includes(b.iata) || (seed >> (ci + 3)) % 2 === 0);
    const departures = [6 * 60 + 5 + ci * 23, 11 * 60 + 40 + ci * 17, 17 * 60 + 15 + ci * 11];
    departures.forEach((dep, di) => {
      const r = (seed >> (ci * 3 + di)) & 0xff;
      const base = 89 + km * 0.11 + (r % 90) - (direct ? 0 : 35) + (di === 2 ? 25 : 0);
      const price = Math.round(Math.max(79, base) * (s.cabin === "business" || s.cabin === "first" ? 3.2 : 1));
      let segments: FlightSegment[];
      if (direct && (s.maxStops ?? 1) >= 0) {
        segments = [
          {
            carrier: code,
            carrierName: name,
            flightNumber: `${code}${100 + ((r * 7 + di * 13) % 2800)}`,
            from: a.iata,
            to: b.iata,
            departLocal: at(s.date, dep),
            arriveLocal: at(s.date, dep + flyMin + shift),
            durationMin: flyMin,
          },
        ];
      } else {
        if ((s.maxStops ?? 1) < 1) return;
        const h = airportByCode(hub)!;
        const leg1 = Math.round(40 + distanceKm(a, h) / 12.5);
        const leg2 = Math.round(40 + distanceKm(h, b) / 12.5);
        const s1 = tzShift(a.lng, h.lng);
        const s2 = tzShift(h.lng, b.lng);
        const layover = 55 + (r % 60);
        segments = [
          { carrier: code, carrierName: name, flightNumber: `${code}${200 + (r % 2500)}`, from: a.iata, to: h.iata, departLocal: at(s.date, dep), arriveLocal: at(s.date, dep + leg1 + s1), durationMin: leg1 },
          {
            carrier: code,
            carrierName: name,
            flightNumber: `${code}${300 + ((r * 3) % 2500)}`,
            from: h.iata,
            to: b.iata,
            departLocal: at(s.date, dep + leg1 + s1 + layover),
            arriveLocal: at(s.date, dep + leg1 + s1 + layover + leg2 + s2),
            durationMin: leg2,
          },
        ];
      }
      const first = segments[0];
      const last = segments.at(-1)!;
      offers.push({
        id: `sample_${code}_${s.from}${s.to}_${s.date}_${di}`,
        provider: "sample",
        price,
        currency: "USD",
        airline: code,
        airlineName: name,
        from: first.from,
        to: last.to,
        departLocal: first.departLocal,
        arriveLocal: last.arriveLocal,
        durationMin: segments.reduce((n, x) => n + x.durationMin, 0) + (segments.length > 1 ? 55 + (r % 60) : 0),
        stops: segments.length - 1,
        segments,
        cabin: s.cabin ?? "economy",
        checkedBagsIncluded: 0,
        changeable: true,
        refundable: false,
      });
    });
  });
  return offers.sort((x, y) => x.price - y.price);
}
