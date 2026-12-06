import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { apiCache } from "@/db/schema";
import { distanceKm, kmToMiles, type LatLng } from "./geo";
import { hotelSearchUrl, type HotelOption, type HotelSearchResult } from "./hotel-types";
import { spend } from "./usage";

/**
 * Hotels near an interview through SerpApi's Google Hotels engine (same key as flights). Search only: the person
 * books on the hotel's or Google's site. Cached 12 hours per place and dates. Without a key, labelled sample hotels.
 */
const CACHE_MS = 12 * 3600_000;

type SerpProperty = {
  name: string;
  link?: string;
  gps_coordinates?: { latitude: number; longitude: number };
  rate_per_night?: { extracted_lowest?: number };
  total_rate?: { extracted_lowest?: number };
  extracted_hotel_class?: number;
  overall_rating?: number;
  reviews?: number;
  images?: { thumbnail?: string }[];
  amenities?: string[];
  property_token?: string;
  type?: string;
};

export function toHotel(p: SerpProperty, near: LatLng | null, i: number): HotelOption {
  const lat = p.gps_coordinates?.latitude ?? null;
  const lng = p.gps_coordinates?.longitude ?? null;
  return {
    id: p.property_token ?? `h${i}-${p.name}`,
    provider: "google",
    name: p.name,
    lat,
    lng,
    miles: near && lat != null && lng != null ? Math.round(kmToMiles(distanceKm(near, { lat, lng })) * 10) / 10 : null,
    nightly: p.rate_per_night?.extracted_lowest ?? null,
    total: p.total_rate?.extracted_lowest ?? null,
    stars: p.extracted_hotel_class ?? null,
    rating: p.overall_rating ?? null,
    reviews: p.reviews ?? null,
    link: p.link ?? null,
    image: p.images?.[0]?.thumbnail ?? null,
    amenities: (p.amenities ?? []).slice(0, 6),
  };
}

function sampleHotels(near: LatLng | null, nights: number): HotelOption[] {
  const names = ["Hampton Inn & Suites", "Courtyard by Marriott", "Hyatt Place", "Residence Inn", "Hilton Garden Inn", "Holiday Inn Express"];
  return names.map((name, i) => {
    const nightly = 139 + i * 23;
    const off = 0.004 + i * 0.006;
    const lat = near ? near.lat + off : null;
    const lng = near ? near.lng - off : null;
    return {
      id: `sample-${i}`,
      provider: "sample",
      name: `${name} (sample)`,
      lat,
      lng,
      miles: near ? Math.round(kmToMiles(distanceKm(near, { lat: lat!, lng: lng! })) * 10) / 10 : null,
      nightly,
      total: nightly * nights,
      stars: i % 3 === 1 ? 4 : 3,
      rating: 4.1 + (i % 4) / 10,
      reviews: 800 + i * 211,
      link: null,
      image: null,
      amenities: ["Free Wi-Fi", i % 2 ? "Free breakfast" : "Fitness center"],
    };
  });
}

/**
 * Hotels near the interview, or, with `name`, hotels matching a name in the interview's city (any distance: they
 * may want a favorite across town).
 */
export async function searchHotels(
  s: { near: LatLng | null; place: string; checkIn: string; checkOut: string; name?: string; city?: string },
  userId?: string,
): Promise<HotelSearchResult> {
  const nights = Math.max(1, Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000));
  const name = s.name?.trim().slice(0, 80);
  const q = name ? `${name}${s.city ? ` ${s.city}` : ""}` : `hotels near ${s.place}`;
  const searchUrl = hotelSearchUrl(q, s.checkIn, s.checkOut);
  const key = process.env.SERPAPI_API_KEY;
  if (!key) return { hotels: name ? [] : sampleHotels(s.near, nights), sample: true, searchUrl };

  const cacheKey = `hotels:${q.toLowerCase()}:${s.checkIn}:${s.checkOut}`;
  const [hit] = await db.select().from(apiCache).where(eq(apiCache.key, cacheKey));
  let props: SerpProperty[];
  if (hit && Date.now() - hit.fetchedAt.getTime() < CACHE_MS) props = hit.data as SerpProperty[];
  else {
    await spend(userId, "serpapi");
    const params = new URLSearchParams({ engine: "google_hotels", q, check_in_date: s.checkIn, check_out_date: s.checkOut, adults: "1", currency: "USD", gl: "us", hl: "en", api_key: key });
    const res = await fetch(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(30_000) });
    const body = (await res.json()) as { properties?: SerpProperty[]; error?: string } & Partial<SerpProperty>;
    if (!res.ok || body.error) {
      if (body.error && /hasn't returned any results/i.test(body.error)) return { hotels: [], sample: false, searchUrl };
      throw new Error(`SerpApi hotels ${res.status}: ${(body.error ?? "").slice(0, 200)}`);
    }
    // A name that matches one hotel exactly comes back as that hotel alone, not a list.
    const list = body.properties ?? (body.name ? [body as SerpProperty] : []);
    props = list.filter((p) => p.type !== "vacation rental").slice(0, 30);
    await db
      .insert(apiCache)
      .values({ key: cacheKey, data: props, fetchedAt: new Date() })
      .onConflictDoUpdate({ target: apiCache.key, set: { data: props, fetchedAt: new Date() } });
  }
  const hotels = props.map((p, i) => toHotel(p, s.near, i));
  return { hotels, sample: false, searchUrl };
}

/** Best first: close to the interview, then good value, then well rated. A mile is worth about $25 a night. */
export function rankHotels(hotels: HotelOption[]) {
  const score = (h: HotelOption) => (h.nightly ?? 400) + (h.miles ?? 5) * 25 - ((h.rating ?? 3.5) - 3.5) * 40;
  return [...hotels].sort((a, b) => score(a) - score(b));
}
