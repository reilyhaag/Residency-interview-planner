import airportsJson from "@/data/airports.json";

/** US airports with scheduled service (OurAirports, public domain), large and medium. */
export type Airport = { iata: string; name: string; city: string; state: string; lat: number; lng: number; large: boolean };
export const AIRPORTS = airportsJson as Airport[];
const BY_CODE = new Map(AIRPORTS.map((a) => [a.iata, a]));

export type LatLng = { lat: number; lng: number };

export const airportByCode = (code: string | null | undefined) => (code ? BY_CODE.get(code.trim().toUpperCase()) : undefined);

export function distanceKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const kmToMiles = (km: number) => km * 0.621371;

/**
 * Airports worth flying into for a place, best first. A large hub a little further away usually beats a small
 * regional airport next door (more nonstops, cheaper fares), so large airports get a distance allowance.
 */
export function nearbyAirports(p: LatLng, limit = 3, maxKm = 200): (Airport & { km: number })[] {
  return AIRPORTS.map((a) => ({ ...a, km: distanceKm(p, a) }))
    .filter((a) => a.km <= maxKm)
    .sort((x, y) => (x.large ? x.km - 60 : x.km) - (y.large ? y.km - 60 : y.km))
    .slice(0, limit);
}

export function searchAirports(q: string, limit = 8): Airport[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  const code = AIRPORTS.filter((a) => a.iata.toLowerCase() === t);
  const rest = AIRPORTS.filter(
    (a) => a.iata.toLowerCase() !== t && (a.iata.toLowerCase().startsWith(t) || a.city.toLowerCase().includes(t) || a.name.toLowerCase().includes(t)),
  ).sort((x, y) => Number(y.large) - Number(x.large));
  return [...code, ...rest].slice(0, limit);
}
