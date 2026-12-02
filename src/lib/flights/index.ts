import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { apiCache } from "@/db/schema";
import { searchDuffel } from "./duffel";
import { sampleOffers } from "./sample";
import { searchLinks, type FlightSearch, type FlightSearchResult } from "./types";

/** Fares move, but searching the same route twice in a few minutes shouldn't cost a second API call. */
const CACHE_MS = 30 * 60_000;
const IATA = /^[A-Z]{3}$/;

export async function searchFlights(s: FlightSearch): Promise<FlightSearchResult> {
  const search = { ...s, from: s.from.toUpperCase(), to: s.to.toUpperCase() };
  if (!IATA.test(search.from) || !IATA.test(search.to) || !/^\d{4}-\d{2}-\d{2}$/.test(search.date))
    throw new Error("Search needs two airport codes and a date");
  const links = searchLinks(search);
  const token = process.env.DUFFEL_ACCESS_TOKEN;
  if (!token) return { offers: sampleOffers(search), provider: "sample", sample: true, links };

  const key = `flights:${search.from}:${search.to}:${search.date}:${search.cabin ?? "economy"}:${search.maxStops ?? 1}`;
  const [hit] = await db.select().from(apiCache).where(eq(apiCache.key, key));
  if (hit && Date.now() - hit.fetchedAt.getTime() < CACHE_MS)
    return { offers: hit.data as FlightSearchResult["offers"], provider: "duffel", sample: false, links };

  const offers = (await searchDuffel(search, token))
    .sort((a, b) => a.price - b.price)
    .slice(0, 60);
  await db
    .insert(apiCache)
    .values({ key, data: offers, fetchedAt: new Date() })
    .onConflictDoUpdate({ target: apiCache.key, set: { data: offers, fetchedAt: new Date() } });
  return { offers, provider: "duffel", sample: false, links };
}
