import "server-only";
import type { FlightOffer, FlightSearch, FlightSegment } from "./types";

/**
 * Duffel flight search (https://duffel.com/docs/api/v2/offer-requests), an optional alternative to SerpApi. Real
 * airline fares need a live (verified) Duffel account; test tokens mostly return Duffel's made-up test airline.
 * We only search: booking stays on the airline's own site so the applicant earns status and card points.
 */
const API = "https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=15000";

type DuffelPlace = { iata_code: string };
type DuffelCarrier = { iata_code: string; name: string };
type DuffelSegment = {
  origin: DuffelPlace;
  destination: DuffelPlace;
  departing_at: string;
  arriving_at: string;
  duration: string | null;
  marketing_carrier: DuffelCarrier;
  marketing_carrier_flight_number: string;
  operating_carrier?: DuffelCarrier;
  passengers?: { baggages?: { type: string; quantity: number }[] }[];
};
type DuffelOffer = {
  id: string;
  total_amount: string;
  total_currency: string;
  owner: DuffelCarrier;
  slices: { duration: string | null; segments: DuffelSegment[] }[];
  conditions?: {
    refund_before_departure?: { allowed: boolean } | null;
    change_before_departure?: { allowed: boolean } | null;
  };
};

/** ISO 8601 duration ("PT2H35M", "P1DT1H") to minutes. */
export function isoMinutes(d: string | null | undefined): number {
  const m = d?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

const localMinute = (t: string) => t.slice(0, 16); // "2026-12-10T07:15:00" -> "2026-12-10T07:15"

function minutesBetween(a: string, b: string) {
  // Local times in different zones; only used as a fallback when Duffel leaves duration out.
  return Math.max(0, Math.round((Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 60000));
}

export function toOffer(o: DuffelOffer, cabin: string): FlightOffer {
  const slice = o.slices[0];
  const segments: FlightSegment[] = slice.segments.map((s) => ({
    carrier: s.marketing_carrier.iata_code,
    carrierName: s.marketing_carrier.name,
    flightNumber: `${s.marketing_carrier.iata_code}${s.marketing_carrier_flight_number}`,
    operatingCarrier: s.operating_carrier?.iata_code !== s.marketing_carrier.iata_code ? s.operating_carrier?.iata_code : undefined,
    from: s.origin.iata_code,
    to: s.destination.iata_code,
    departLocal: localMinute(s.departing_at),
    arriveLocal: localMinute(s.arriving_at),
    durationMin: isoMinutes(s.duration) || minutesBetween(s.departing_at, s.arriving_at),
  }));
  const first = segments[0];
  const last = segments.at(-1)!;
  const bags = slice.segments[0].passengers?.[0]?.baggages?.find((b) => b.type === "checked")?.quantity;
  return {
    id: o.id,
    provider: "duffel",
    price: Number(o.total_amount),
    currency: o.total_currency,
    airline: o.owner.iata_code,
    airlineName: o.owner.name,
    from: first.from,
    to: last.to,
    departLocal: first.departLocal,
    arriveLocal: last.arriveLocal,
    durationMin: isoMinutes(slice.duration) || segments.reduce((n, s) => n + s.durationMin, 0),
    stops: segments.length - 1,
    segments,
    cabin,
    checkedBagsIncluded: bags,
    refundable: o.conditions?.refund_before_departure?.allowed,
    changeable: o.conditions?.change_before_departure?.allowed,
  };
}

export async function searchDuffel(s: FlightSearch, token: string): Promise<FlightOffer[]> {
  const cabin = s.cabin ?? "economy";
  const res = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Duffel-Version": "v2",
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      data: {
        slices: [{ origin: s.from, destination: s.to, departure_date: s.date }],
        passengers: [{ type: "adult" }],
        cabin_class: cabin,
        max_connections: s.maxStops ?? 1,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Duffel ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { data: { offers: DuffelOffer[] } };
  return body.data.offers.map((o) => toOffer(o, cabin));
}
