import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { apiCache } from "@/db/schema";
import { searchDuffel } from "./duffel";
import { searchSerpApi } from "./serpapi";
import { sampleOffers } from "./sample";
import { searchLinks, type FlightSearch, type FlightSearchResult } from "./types";
import { spend } from "@/lib/usage";

/**
 * Searches are cached for 6 hours per route, date and cabin: fares rarely move enough within that to change a pick,
 * and it keeps a whole interview season inside SerpApi's free monthly searches.
 */
const CACHE_MS = 6 * 3600_000;
const IATA = /^[A-Z]{3}$/;
/** One airport or several, comma-separated ("SFO,SJC,OAK"): Google Flights searches them all at once. */
const codes = (s: string) => [...new Set(s.toUpperCase().split(",").map((x) => x.trim()).filter(Boolean))].sort();

/** `userId` counts uncached (paid) searches against their daily allowance (lib/usage.ts). */
export async function searchFlights(s: FlightSearch, userId?: string): Promise<FlightSearchResult> {
  const from = codes(s.from);
  const to = codes(s.to);
  const ok = (list: string[]) => list.length >= 1 && list.length <= 6 && list.every((c) => IATA.test(c));
  if (!ok(from) || !ok(to) || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) throw new Error("Search needs airport codes and a date");
  const search = { ...s, from: from.join(","), to: to.join(",") };
  // Links, sample fares and Duffel take one airport per end: the first.
  const single = { ...s, from: from[0], to: to[0] };
  const links = searchLinks(single);
  // Google Flights via SerpApi first (search only), then Duffel, else clearly labelled sample fares.
  const serp = process.env.SERPAPI_API_KEY;
  const duffel = process.env.DUFFEL_ACCESS_TOKEN;
  if (!serp && !duffel) return { offers: sampleOffers(single), provider: "sample", sample: true, links };
  const provider = serp ? "google" : "duffel";

  const key = `flights:${provider}:${search.from}:${search.to}:${search.date}:${search.cabin ?? "economy"}:${search.maxStops ?? 1}`;
  const [hit] = await db.select().from(apiCache).where(eq(apiCache.key, key));
  if (hit && Date.now() - hit.fetchedAt.getTime() < CACHE_MS)
    return { offers: hit.data as FlightSearchResult["offers"], provider, sample: false, links };

  await spend(userId, "serpapi");
  const offers = (serp ? await searchSerpApi(search, serp) : await searchDuffel(single, duffel!))
    .sort((a, b) => a.price - b.price)
    .slice(0, 120);
  await db
    .insert(apiCache)
    .values({ key, data: offers, fetchedAt: new Date() })
    .onConflictDoUpdate({ target: apiCache.key, set: { data: offers, fetchedAt: new Date() } });
  return { offers, provider, sample: false, links };
}
