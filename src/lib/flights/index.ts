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

/** `userId` counts uncached (paid) searches against their daily allowance (lib/usage.ts). */
export async function searchFlights(s: FlightSearch, userId?: string): Promise<FlightSearchResult> {
  const search = { ...s, from: s.from.toUpperCase(), to: s.to.toUpperCase() };
  if (!IATA.test(search.from) || !IATA.test(search.to) || !/^\d{4}-\d{2}-\d{2}$/.test(search.date))
    throw new Error("Search needs two airport codes and a date");
  const links = searchLinks(search);
  // Google Flights via SerpApi first (search only), then Duffel, else clearly labelled sample fares.
  const serp = process.env.SERPAPI_API_KEY;
  const duffel = process.env.DUFFEL_ACCESS_TOKEN;
  if (!serp && !duffel) return { offers: sampleOffers(search), provider: "sample", sample: true, links };
  const provider = serp ? "google" : "duffel";

  const key = `flights:${provider}:${search.from}:${search.to}:${search.date}:${search.cabin ?? "economy"}:${search.maxStops ?? 1}`;
  const [hit] = await db.select().from(apiCache).where(eq(apiCache.key, key));
  if (hit && Date.now() - hit.fetchedAt.getTime() < CACHE_MS)
    return { offers: hit.data as FlightSearchResult["offers"], provider, sample: false, links };

  await spend(userId, "serpapi");
  const offers = (serp ? await searchSerpApi(search, serp) : await searchDuffel(search, duffel!))
    .sort((a, b) => a.price - b.price)
    .slice(0, 60);
  await db
    .insert(apiCache)
    .values({ key, data: offers, fetchedAt: new Date() })
    .onConflictDoUpdate({ target: apiCache.key, set: { data: offers, fetchedAt: new Date() } });
  return { offers, provider, sample: false, links };
}
