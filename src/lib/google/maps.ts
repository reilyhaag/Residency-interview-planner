import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { apiCache } from "@/db/schema";
import { distanceKm, kmToMiles, type LatLng } from "@/lib/geo";
import { spend } from "@/lib/usage";

/**
 * Google Maps Platform, server side: Routes API (drive and transit), Geocoding API and Places API (New).
 * Uses GOOGLE_MAPS_API_KEY (keep it server-only and restricted to those three APIs). Without a key, drive times
 * fall back to a straight-line estimate and transit shows a Google Maps link instead of a schedule.
 */
const KEY = () => process.env.GOOGLE_MAPS_API_KEY;
export const hasGoogleMaps = () => !!KEY();

/**
 * Cached Google calls. Each paid call counts against the app's daily Google allowance (lib/usage.ts). Failures
 * aren't cached (a quota error or a bad key shouldn't stick for a week); an answer that's empty ("no such
 * address") is cached for `missAgeMs` so it isn't re-billed on every save. `load` returns `cache: false` for an
 * answer that's only partly there, to use now and ask again next time.
 */
type Stored<T> = { v: T; miss: boolean };
async function cached<T>(key: string, maxAgeMs: number, load: () => Promise<{ value: T; cache?: boolean }>, missAgeMs = 86_400_000): Promise<T> {
  const k = `v2:${key}`;
  const [hit] = await db.select().from(apiCache).where(eq(apiCache.key, k));
  if (hit) {
    const stored = hit.data as Stored<T>;
    if (Date.now() - hit.fetchedAt.getTime() < (stored.miss ? missAgeMs : maxAgeMs)) return stored.v;
  }
  await spend(null, "google");
  const { value, cache = true } = await load();
  if (cache) {
    const data: Stored<T> = { v: value, miss: value == null || (Array.isArray(value) && !value.length) };
    await db
      .insert(apiCache)
      .values({ key: k, data, fetchedAt: new Date() })
      .onConflictDoUpdate({ target: apiCache.key, set: { data, fetchedAt: new Date() } });
  }
  return value;
}

// ---------- Routes ----------
export type TransitStep = { line: string; vehicle: string; stops?: number; minutes: number };
export type GroundOption = {
  mode: "drive" | "transit" | "rideshare";
  minutes: number;
  miles: number;
  /** Rough cost in dollars: transit fare when Google has it, a rideshare estimate, or parking-free driving (0). */
  cost?: number;
  costNote?: string;
  steps?: TransitStep[];
  estimated: boolean; // true when not from Google
  mapsUrl: string;
};

const secs = (d: string | undefined) => Math.round(Number((d ?? "0s").replace("s", "")) / 60);

export function mapsDirectionsUrl(from: LatLng, to: LatLng, mode: "driving" | "transit") {
  return `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=${mode}`;
}

/** Rideshare fare from distance and time: a typical UberX/Lyft standard rate. An estimate, labelled as one. */
export function rideshareEstimate(miles: number, minutes: number) {
  const fare = 3.5 + 1.4 * miles + 0.32 * minutes + 2.5; // base + mileage + time + booking fee
  return { low: Math.round(fare * 0.85), high: Math.round(fare * 1.35) };
}

type RoutesResponse = {
  routes?: {
    duration?: string;
    distanceMeters?: number;
    travelAdvisory?: { transitFare?: { currencyCode?: string; units?: string; nanos?: number } };
    legs?: {
      steps?: {
        travelMode?: string;
        staticDuration?: string;
        transitDetails?: { stopCount?: number; transitLine?: { name?: string; nameShort?: string; vehicle?: { type?: string } } };
      }[];
    }[];
  }[];
};

async function computeRoute(from: LatLng, to: LatLng, mode: "DRIVE" | "TRANSIT", when?: { depart?: Date; arrive?: Date }) {
  const body: Record<string, unknown> = {
    origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
    destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
    travelMode: mode,
    languageCode: "en-US",
    units: "IMPERIAL",
  };
  // Google rejects times in the past; leave them out and it uses "now".
  const future = (d?: Date) => d && d.getTime() > Date.now() + 60_000;
  if (mode === "DRIVE") {
    body.routingPreference = "TRAFFIC_AWARE";
    if (future(when?.depart)) body.departureTime = when!.depart!.toISOString();
  } else if (future(when?.arrive)) body.arrivalTime = when!.arrive!.toISOString();
  else if (future(when?.depart)) body.departureTime = when!.depart!.toISOString();

  const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": KEY()!,
      "X-Goog-FieldMask":
        "routes.duration,routes.distanceMeters,routes.travelAdvisory.transitFare,routes.legs.steps.travelMode,routes.legs.steps.staticDuration,routes.legs.steps.transitDetails.stopCount,routes.legs.steps.transitDetails.transitLine.name,routes.legs.steps.transitDetails.transitLine.nameShort,routes.legs.steps.transitDetails.transitLine.vehicle.type",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const msg = `Routes API ${res.status}: ${(await res.text()).slice(0, 300)}`;
    if (res.status === 403) console.error(`[routes] ${msg}`);
    throw new Error(msg);
  }
  return ((await res.json()) as RoutesResponse).routes?.[0];
}

/**
 * Ways to get between an airport and an interview location. `depart`/`arrive` are real instants (see
 * lib/timezones.ts); they only shape transit schedules and traffic.
 */
export async function groundOptions(from: LatLng, to: LatLng, when?: { depart?: Date; arrive?: Date }): Promise<GroundOption[]> {
  const straightMiles = kmToMiles(distanceKm(from, to));
  const driveUrl = mapsDirectionsUrl(from, to, "driving");
  const transitUrl = mapsDirectionsUrl(from, to, "transit");

  let drive: GroundOption;
  let transit: GroundOption | null = null;
  if (KEY()) {
    // Cached by place and hour, so re-opening a trip doesn't re-bill.
    const hour = (when?.arrive ?? when?.depart)?.toISOString().slice(0, 13) ?? "now";
    const k = `routes:${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}@${hour}`;
    // A failed lookup falls back to estimates now and is asked again next time; only full answers are kept.
    const [d, t] = await cached(k, 7 * 86_400_000, async () => {
      const [dr, tr] = await Promise.allSettled([computeRoute(from, to, "DRIVE", when), computeRoute(from, to, "TRANSIT", when)]);
      for (const r of [dr, tr]) if (r.status === "rejected") console.error("[maps] route lookup failed:", r.reason instanceof Error ? r.reason.message : r.reason);
      const value = [dr.status === "fulfilled" ? dr.value : undefined, tr.status === "fulfilled" ? tr.value : undefined] as const;
      return { value, cache: dr.status === "fulfilled" && tr.status === "fulfilled" };
    }).catch((e) => {
      console.error("[maps] routes unavailable:", e instanceof Error ? e.message : e);
      return [undefined, undefined] as const;
    });
    const dMiles = d?.distanceMeters ? d.distanceMeters / 1609.34 : straightMiles * 1.3;
    drive = { mode: "drive", minutes: d ? secs(d.duration) : Math.round((straightMiles * 1.3) / 0.6), miles: round1(dMiles), estimated: !d, mapsUrl: driveUrl };
    if (t?.duration) {
      const fare = t.travelAdvisory?.transitFare;
      const steps: TransitStep[] = (t.legs ?? [])
        .flatMap((l) => l.steps ?? [])
        .filter((s) => s.travelMode === "TRANSIT" && s.transitDetails)
        .map((s) => ({
          line: s.transitDetails!.transitLine?.nameShort || s.transitDetails!.transitLine?.name || "Transit",
          vehicle: (s.transitDetails!.transitLine?.vehicle?.type ?? "TRANSIT").toLowerCase().replace(/_/g, " "),
          stops: s.transitDetails!.stopCount,
          minutes: secs(s.staticDuration),
        }));
      transit = {
        mode: "transit",
        minutes: secs(t.duration),
        miles: round1((t.distanceMeters ?? 0) / 1609.34),
        cost: fare ? Number(fare.units ?? 0) + (fare.nanos ?? 0) / 1e9 : undefined,
        costNote: fare ? undefined : "Fare not listed",
        steps,
        estimated: false,
        mapsUrl: transitUrl,
      };
    }
  } else {
    // No key: city driving averages about 36 mph door to door, on roads ~1.3x the straight line.
    drive = { mode: "drive", minutes: Math.round((straightMiles * 1.3) / 0.6) + 5, miles: round1(straightMiles * 1.3), estimated: true, mapsUrl: driveUrl };
  }
  const rs = rideshareEstimate(drive.miles, drive.minutes);
  const out: GroundOption[] = [
    { ...drive, mode: "rideshare", cost: Math.round((rs.low + rs.high) / 2), costNote: `About $${rs.low}–$${rs.high} (estimate)` },
    { ...drive, costNote: "Rental car or your own; add parking" },
  ];
  out.push(transit ?? { mode: "transit", minutes: 0, miles: 0, estimated: true, costNote: KEY() ? "No transit route found" : "Check schedules on Google Maps", mapsUrl: transitUrl });
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export type RoadTrip = { hours: number; miles: number };
export const roadKey = (a: LatLng, b: LatLng) => `${a.lat.toFixed(4)},${a.lng.toFixed(4)}>${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

/** Road trips for many pairs: one cache read for all of them, then the Routes API only for ones not seen in 30 days. */
export async function roadTrips(pairs: [LatLng, LatLng][]): Promise<Map<string, RoadTrip>> {
  const out = new Map<string, RoadTrip>();
  if (!KEY() || !pairs.length) return out;
  const keys = [...new Set(pairs.map(([a, b]) => roadKey(a, b)))];
  const hits = await db.select().from(apiCache).where(inArray(apiCache.key, keys.map((k) => `v2:road:${k}`)));
  const fresh = new Set<string>();
  for (const h of hits) {
    const stored = h.data as Stored<RoadTrip | null>;
    if (Date.now() - h.fetchedAt.getTime() >= (stored.miss ? 86_400_000 : 30 * 86_400_000)) continue;
    const k = h.key.slice("v2:road:".length);
    fresh.add(k);
    if (stored.v) out.set(k, stored.v);
  }
  const missing = pairs.filter(([a, b]) => !fresh.has(roadKey(a, b)));
  const queue = [...missing];
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      while (queue.length) {
        const [a, b] = queue.shift()!;
        const r = await roadTrip(a, b).catch(() => null);
        if (r) out.set(roadKey(a, b), r);
      }
    }),
  );
  return out;
}

/** Door-to-door driving between two exact places (Routes API, typical traffic). null without a key or route. */
export async function roadTrip(from: LatLng, to: LatLng): Promise<RoadTrip | null> {
  if (!KEY()) return null;
  // A failed lookup isn't cached (roadTrips asks again next time); "no road route" is, briefly.
  return cached(`road:${roadKey(from, to)}`, 30 * 86_400_000, async () => {
    const r = await computeRoute(from, to, "DRIVE");
    return { value: r?.duration && r.distanceMeters ? { hours: round1(secs(r.duration) / 60), miles: Math.round(r.distanceMeters / 1609.34) } : null };
  });
}

// ---------- Geocoding ----------
export async function geocode(address: string): Promise<(LatLng & { formatted: string }) | null> {
  if (!KEY() || !address.trim()) return null;
  return cached(`geocode:${address.trim().toLowerCase()}`, 90 * 86_400_000, async () => {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?region=us&address=${encodeURIComponent(address)}&key=${KEY()}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as { status?: string; error_message?: string; results?: { formatted_address: string; geometry: { location: LatLng } }[] };
    // ZERO_RESULTS is an answer (cached briefly); REQUEST_DENIED, OVER_QUERY_LIMIT and the like are failures.
    if (body.status !== "OK" && body.status !== "ZERO_RESULTS") throw new Error(`Geocoding ${body.status}: ${(body.error_message ?? "").slice(0, 200)}`);
    const r = body.results?.[0];
    return { value: r ? { lat: r.geometry.location.lat, lng: r.geometry.location.lng, formatted: r.formatted_address } : null };
  });
}

// ---------- Places: hospitals not in the program list ----------
export type PlaceHit = { placeId: string; name: string; address: string; city: string; state: string; lat: number; lng: number; website?: string };

type PlacesResponse = {
  places?: {
    id: string;
    displayName?: { text: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    websiteUri?: string;
    addressComponents?: { shortText: string; types: string[] }[];
  }[];
};

// When Google refuses the key for both Places versions, stop asking for an hour instead of on every page load.
let placesRefusedUntil = 0;
class PlacesRefused extends Error {}

/** Places API (New): text search for hospitals. */
async function searchNew(query: string): Promise<PlaceHit[]> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": KEY()!,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.websiteUri,places.addressComponents",
    },
    body: JSON.stringify({ textQuery: query, includedType: "hospital", regionCode: "US", pageSize: 8 }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 403) {
    const err = ((await res.json().catch(() => null)) as { error?: { message?: string; details?: { reason?: string }[] } } | null)?.error;
    throw new PlacesRefused(`Places API (New): ${err?.message ?? "403"} ${err?.details?.map((d) => d.reason).filter(Boolean).join(",") ?? ""}`.trim());
  }
  if (!res.ok) throw new Error(`Places API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as PlacesResponse;
  return (body.places ?? [])
    .filter((p) => p.location)
    .map((p) => {
      const comp = (t: string) => p.addressComponents?.find((c) => c.types?.includes(t))?.shortText ?? "";
      return {
        placeId: p.id,
        name: p.displayName?.text ?? "Hospital",
        address: p.formattedAddress ?? "",
        city: comp("locality") || comp("sublocality") || comp("postal_town"),
        state: comp("administrative_area_level_1"),
        lat: p.location!.latitude,
        lng: p.location!.longitude,
        website: p.websiteUri,
      };
    });
}

/** City and state from a US address like "535 E 70th St, New York, NY 10021, USA". */
export function cityStateOf(address: string): { city: string; state: string } {
  const parts = address.split(",").map((x) => x.trim());
  const i = parts.findIndex((x) => /^[A-Z]{2}( \d{5}(-\d{4})?)?$/.test(x));
  return i > 0 ? { city: parts[i - 1], state: parts[i].slice(0, 2) } : { city: "", state: "" };
}

/** The older Places API (Text Search), for keys that have it enabled instead of Places API (New). */
async function searchLegacy(query: string): Promise<PlaceHit[]> {
  const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?type=hospital&region=us&query=${encodeURIComponent(query)}&key=${KEY()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  const body = (await res.json()) as {
    status: string;
    error_message?: string;
    results?: { place_id: string; name: string; formatted_address?: string; geometry?: { location: LatLng } }[];
  };
  if (body.status === "REQUEST_DENIED") throw new PlacesRefused(`Places API: ${body.error_message ?? "request denied"}`);
  if (body.status !== "OK" && body.status !== "ZERO_RESULTS") throw new Error(`Places API ${body.status}: ${body.error_message ?? ""}`);
  return (body.results ?? [])
    .filter((r) => r.geometry)
    .slice(0, 8)
    .map((r) => ({ placeId: r.place_id, name: r.name, address: r.formatted_address ?? "", ...cityStateOf(r.formatted_address ?? ""), lat: r.geometry!.location.lat, lng: r.geometry!.location.lng }));
}

/** Hospitals matching a search, from Places API (New), or the older Places API if that's the one the key allows. */
export async function searchHospitals(query: string): Promise<PlaceHit[]> {
  if (!KEY() || query.trim().length < 3 || Date.now() < placesRefusedUntil) return [];
  return cached(`places:${query.trim().toLowerCase()}`, 30 * 86_400_000, async (): Promise<{ value: PlaceHit[] }> => {
    try {
      return { value: await searchNew(query) };
    } catch (e) {
      if (!(e instanceof PlacesRefused)) throw e;
      try {
        return { value: await searchLegacy(query) };
      } catch (e2) {
        if (e2 instanceof PlacesRefused) throw new PlacesRefused(`${e.message} | ${e2.message}`);
        throw e2;
      }
    }
  }).catch((e) => {
    if (!(e instanceof PlacesRefused)) throw e;
    placesRefusedUntil = Date.now() + 3_600_000;
    console.error(`[places] Google refused the key for both Places APIs (pausing lookups for an hour): ${e.message}`);
    return [];
  });
}

