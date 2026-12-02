import "server-only";
import { eq } from "drizzle-orm";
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
  if (!res.ok) throw new Error(`Routes API ${res.status}: ${(await res.text()).slice(0, 300)}`);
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

export async function searchHospitals(query: string): Promise<PlaceHit[]> {
  if (!KEY() || query.trim().length < 3) return [];
  return cached(`places:${query.trim().toLowerCase()}`, 30 * 86_400_000, async () => {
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
    if (!res.ok) throw new Error(`Places API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as PlacesResponse;
    const value = (body.places ?? [])
      .filter((p) => p.location)
      .map((p) => {
        const comp = (t: string) => p.addressComponents?.find((c) => c.types.includes(t))?.shortText ?? "";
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
    return { value };
  });
}
