// Shared by the server (providers) and the browser (flight cards), so no server-only imports here.

export type FlightSegment = {
  carrier: string; // marketing carrier IATA, e.g. "DL"
  carrierName: string;
  flightNumber: string; // e.g. "DL1234"
  operatingCarrier?: string;
  from: string; // IATA
  to: string;
  /** Local times at each airport, "YYYY-MM-DDTHH:MM". */
  departLocal: string;
  arriveLocal: string;
  durationMin: number;
  /** Aircraft type, e.g. "Embraer 175" (regional jets cancel more often). */
  aircraft?: string;
  /** Google Flights flags flights that are often delayed by 30+ minutes. */
  oftenDelayed?: boolean;
};

export type FlightOffer = {
  /** Provider's id for this result. Fares change; check the airline's site before booking. */
  id: string;
  /** "manual": a flight they booked themselves and typed in. */
  provider: "google" | "duffel" | "sample" | "manual";
  price: number;
  currency: string;
  /** The airline selling the ticket (what earns co-brand card points). */
  airline: string;
  airlineName: string;
  from: string;
  to: string;
  departLocal: string;
  arriveLocal: string;
  durationMin: number;
  stops: number;
  segments: FlightSegment[];
  cabin: string;
  /** Checked bags included in the fare, when the provider says. */
  checkedBagsIncluded?: number;
  refundable?: boolean;
  changeable?: boolean;
};

export type FlightSearch = {
  from: string;
  to: string;
  date: string; // YYYY-MM-DD
  cabin?: "economy" | "premium_economy" | "business" | "first";
  maxStops?: number;
};

export type FlightSearchResult = {
  offers: FlightOffer[];
  provider: FlightOffer["provider"];
  /** True when these aren't real fares (no SERPAPI_API_KEY or DUFFEL_ACCESS_TOKEN set). */
  sample: boolean;
  links: { label: string; url: string }[];
};

/** Airports touched by an offer, including connections: where lounge access matters. */
export function airportsTouched(o: Pick<FlightOffer, "segments">): string[] {
  const out: string[] = [];
  o.segments.forEach((s, i) => {
    if (i === 0) out.push(s.from);
    out.push(s.to);
  });
  // Flights typed in by hand can leave an airport blank.
  for (let i = out.length - 1; i >= 0; i--) if (!out[i]) out.splice(i, 1);
  // The final arrival airport is rarely a lounge stop; departures and connections are.
  return out.slice(0, -1);
}

export function formatDuration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m.toString().padStart(2, "0")}m` : `${m}m`;
}

/** Search links for doing the actual booking (or checking fares when no API key is set). */
export function searchLinks(s: FlightSearch): { label: string; url: string }[] {
  const q = encodeURIComponent(`Flights from ${s.from} to ${s.to} on ${s.date} one way`);
  return [
    { label: "Google Flights", url: `https://www.google.com/travel/flights?q=${q}` },
    { label: "Kayak", url: `https://www.kayak.com/flights/${s.from}-${s.to}/${s.date}?sort=bestflight_a` },
  ];
}
