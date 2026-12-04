import "server-only";
import type { FlightOffer, FlightSearch, FlightSegment } from "./types";

/**
 * Google Flights results through SerpApi (https://serpapi.com/google-flights-api). Search only: nothing is held
 * or booked, which is all the planner needs. One-way searches (type=2); times come back local to each airport.
 */
type SerpAirport = { id: string; name?: string; time: string };
type SerpLeg = {
  departure_airport: SerpAirport;
  arrival_airport: SerpAirport;
  duration: number;
  airline: string;
  flight_number: string; // "UA 1234"
  travel_class?: string;
  airplane?: string;
  often_delayed_by_over_30_min?: boolean;
};
type SerpOption = { flights: SerpLeg[]; layovers?: { duration: number; id: string }[]; total_duration: number; price?: number; type?: string };
type SerpResponse = { best_flights?: SerpOption[]; other_flights?: SerpOption[]; error?: string };

const CABIN: Record<string, string> = { economy: "1", premium_economy: "2", business: "3", first: "4" };
const local = (t: string) => t.replace(" ", "T").slice(0, 16); // "2027-02-27 22:35" -> "2027-02-27T22:35"
const code = (flightNumber: string) => flightNumber.trim().split(/\s+/)[0].toUpperCase();

export function toOffer(o: SerpOption, cabin: string, i: number): FlightOffer | null {
  if (o.price == null || !o.flights?.length) return null;
  const segments: FlightSegment[] = o.flights.map((f) => ({
    carrier: code(f.flight_number),
    carrierName: f.airline,
    flightNumber: f.flight_number.replace(/\s+/g, ""),
    from: f.departure_airport.id,
    to: f.arrival_airport.id,
    departLocal: local(f.departure_airport.time),
    arriveLocal: local(f.arrival_airport.time),
    durationMin: f.duration,
    ...(f.airplane ? { aircraft: f.airplane } : {}),
    ...(f.often_delayed_by_over_30_min ? { oftenDelayed: true } : {}),
  }));
  const first = segments[0];
  const last = segments.at(-1)!;
  return {
    id: `gf_${first.from}${last.to}_${first.departLocal}_${segments.map((x) => x.flightNumber).join("-")}_${i}`,
    provider: "google",
    price: o.price,
    currency: "USD",
    airline: first.carrier,
    airlineName: first.carrierName,
    from: first.from,
    to: last.to,
    departLocal: first.departLocal,
    arriveLocal: last.arriveLocal,
    durationMin: o.total_duration,
    stops: segments.length - 1,
    segments,
    cabin,
  };
}

export async function searchSerpApi(s: FlightSearch, key: string): Promise<FlightOffer[]> {
  const cabin = s.cabin ?? "economy";
  const params = new URLSearchParams({
    engine: "google_flights",
    departure_id: s.from,
    arrival_id: s.to,
    outbound_date: s.date,
    type: "2", // one way
    travel_class: CABIN[cabin] ?? "1",
    stops: String(Math.min(3, (s.maxStops ?? 1) + 1)), // 1 = nonstop only, 2 = up to 1 stop, 3 = up to 2
    currency: "USD",
    hl: "en",
    gl: "us",
    api_key: key,
  });
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30_000) });
  const body = (await res.json()) as SerpResponse;
  if (!res.ok || body.error) {
    // No flights that day is an empty answer, not a failure.
    if (body.error && /hasn't returned any results/i.test(body.error)) return [];
    throw new Error(`SerpApi ${res.status}: ${(body.error ?? "").slice(0, 200)}`);
  }
  return [...(body.best_flights ?? []), ...(body.other_flights ?? [])].map((o, i) => toOffer(o, cabin, i)).filter((o): o is FlightOffer => !!o);
}
