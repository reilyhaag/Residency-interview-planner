// Drives in the middle of a flown trip: they flew in, so there's no car with them. Pure, so it's tested.
import type { Leg, Trip } from "./itinerary";

export type CarlessDrive = {
  leg: Leg;
  /** Where they'd pick up a rental: the airport they flew into before this drive. */
  pickup: string | null;
  /** Where they'd return it: the airport they fly out of after. Different from pickup means a one-way rental. */
  dropoff: string | null;
  /** First and last days they'd have the car. */
  from: string;
  until: string;
};

/** Drive legs between two interviews on a trip that flies: they need a rental car or a rideshare. */
export function carlessDrives(trip: Trip): CarlessDrive[] {
  if (!trip.legs.some((l) => l.mode === "fly")) return [];
  const out: CarlessDrive[] = [];
  trip.legs.forEach((leg, i) => {
    if (leg.mode !== "drive" || leg.from.kind !== "stop" || leg.to.kind !== "stop") return;
    const before = trip.legs.slice(0, i).reverse().find((l) => l.mode === "fly");
    const after = trip.legs.slice(i + 1).find((l) => l.mode === "fly");
    out.push({ leg, pickup: before?.toAirport ?? null, dropoff: after?.fromAirport ?? null, from: before?.date ?? leg.date, until: after?.date ?? leg.date });
  });
  return out;
}

/** A Kayak car-rental search, one-way when the airports differ. */
export function carRentalUrl(d: Pick<CarlessDrive, "pickup" | "dropoff" | "from" | "until">) {
  if (!d.pickup) return null;
  const where = d.dropoff && d.dropoff !== d.pickup ? `${d.pickup}/${d.dropoff}` : d.pickup;
  return `https://www.kayak.com/cars/${where}/${d.from}/${d.until}`;
}
