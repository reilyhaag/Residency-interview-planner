import "server-only";
import { like } from "drizzle-orm";
import { db } from "@/db";
import { apiCache } from "@/db/schema";
import { sampleOffers } from "@/lib/flights/sample";
import type { FlightOffer, FlightSearch } from "@/lib/flights/types";
import { toHotel } from "@/lib/hotels";
import type { HotelOption } from "@/lib/hotel-types";
import type { LatLng } from "@/lib/geo";

/**
 * Picks are saved from what a search actually returned, never from what the browser (or the helper's card) says:
 * a made-up price, flight or hotel link can't be saved. Offers and hotels are looked up by id in the cached
 * search results they came from.
 */
export class NotFromSearchError extends Error {
  constructor(what: "flight" | "hotel") {
    super(`That ${what} isn't in a recent search. Search again, then pick it.`);
  }
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function trustedOffer(claimed: Pick<FlightOffer, "id" | "provider" | "from" | "to" | "departLocal" | "cabin">): Promise<FlightOffer> {
  const date = claimed.departLocal.slice(0, 10);
  if (claimed.provider === "sample") {
    for (const maxStops of [0, 1, 2]) {
      const hit = sampleOffers({ from: claimed.from, to: claimed.to, date, cabin: claimed.cabin as FlightSearch["cabin"], maxStops }).find((o) => o.id === claimed.id);
      if (hit) return hit;
    }
    throw new NotFromSearchError("flight");
  }
  // Searches can cover several airports per end ("SFO,SJC,OAK"): any cached search that day that included both
  // of the offer's airports is where it could have come from.
  const rows = (await db.select().from(apiCache).where(like(apiCache.key, `flights:${likeEscape(claimed.provider)}:%:${date}:%`))).filter((r) => {
    const [, , from, to] = r.key.split(":");
    return from.split(",").includes(claimed.from) && to.split(",").includes(claimed.to);
  });
  for (const r of rows) {
    const hit = (r.data as FlightOffer[]).find((o) => o.id === claimed.id);
    if (hit) return hit;
  }
  throw new NotFromSearchError("flight");
}

export async function trustedHotel(claimed: Pick<HotelOption, "id" | "provider" | "name">, stay: { checkIn: string; checkOut: string; near: LatLng | null }): Promise<HotelOption> {
  if (claimed.provider === "sample") {
    // Sample hotels have no links or images to trust; keep only the made-up name and numbers.
    return { ...(claimed as HotelOption), link: null, image: null };
  }
  const rows = await db.select().from(apiCache).where(like(apiCache.key, `hotels:%:${stay.checkIn}:${stay.checkOut}`));
  for (const r of rows) {
    const props = r.data as Parameters<typeof toHotel>[0][];
    for (let i = 0; i < props.length; i++) {
      const h = toHotel(props[i], stay.near, i);
      if (h.id === claimed.id) return { ...h, link: h.link && /^https:\/\//.test(h.link) ? h.link : null };
    }
  }
  throw new NotFromSearchError("hotel");
}
