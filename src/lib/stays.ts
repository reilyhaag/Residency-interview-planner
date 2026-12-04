// Hotel nights a trip needs, from its legs: you check in the day you arrive at a stop and check out the day you
// leave it. Pure and tested.
import type { LatLng } from "./geo";
import { addDays, windowTooShort, type Trip } from "./itinerary";

export type Stay = {
  /** Stable key a hotel pick is saved under: the interview and the check-in date. */
  key: string;
  interviewId: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string;
  nights: number;
  location: LatLng | null;
  tripIndex: number;
};

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export function staysFor(trip: Trip): Stay[] {
  const out: Stay[] = [];
  for (const stop of trip.stops) {
    const inLeg = trip.legs.find((l) => l.to.kind === "stop" && l.to.interviewId === stop.interviewId);
    const outLeg = trip.legs.find((l) => l.from.kind === "stop" && l.from.interviewId === stop.interviewId);
    if (!inLeg || !outLeg) continue;
    // Flying in overnight (a leg too short to land the night before) means arriving the next morning: no hotel that night.
    const checkIn = inLeg.mode === "fly" && windowTooShort(inLeg) ? addDays(inLeg.date, 1) : inLeg.date;
    const nights = days(checkIn, outLeg.date);
    if (nights < 1) continue;
    out.push({
      key: `${stop.interviewId}@${checkIn}`,
      interviewId: stop.interviewId,
      checkIn,
      checkOut: outLeg.date,
      nights,
      location: stop.location,
      tripIndex: trip.index,
    });
  }
  return out;
}

/** A typical nightly rate near a hospital, used for trip estimates until a hotel is picked. */
export const DEFAULT_NIGHTLY = 180;
