// Hotel nights a trip needs, from its legs (or the flights picked for them): you check in the day you arrive at a
// stop and check out the day you leave it. Pure and tested.
import type { LatLng } from "./geo";
import { addDays, windowTooShort, type Stop, type Trip } from "./itinerary";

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

type PickedTimes = Map<string, { offer: { departLocal: string; arriveLocal: string } }>;

export function staysFor(trip: Trip, picks?: PickedTimes): Stay[] {
  const out: Stay[] = [];
  for (const stop of trip.stops) {
    const inLeg = trip.legs.find((l) => l.to.kind === "stop" && l.to.interviewId === stop.interviewId);
    const outLeg = trip.legs.find((l) => l.from.kind === "stop" && l.from.interviewId === stop.interviewId);
    if (!inLeg || !outLeg) continue;
    // Flying in overnight (a leg too short to land the night before) means arriving the next morning: no hotel that night.
    const planned = inLeg.mode === "fly" && windowTooShort(inLeg) ? addDays(inLeg.date, 1) : inLeg.date;
    // Picked flights win: the night they land (before 4 am counts as the night before) to the day they fly out.
    const inPick = inLeg.mode === "fly" ? picks?.get(inLeg.key) : undefined;
    const outPick = outLeg.mode === "fly" ? picks?.get(outLeg.key) : undefined;
    const landed = inPick?.offer.arriveLocal;
    const checkIn = landed ? (landed.slice(11, 16) < "04:00" ? addDays(landed.slice(0, 10), -1) : landed.slice(0, 10)) : planned;
    const checkOut = outPick ? outPick.offer.departLocal.slice(0, 10) : outLeg.date;
    const nights = days(checkIn, checkOut);
    if (nights < 1) continue;
    out.push({
      // Keyed by the planned check-in, so a hotel pick stays attached when a flight pick shifts the dates.
      key: `${stop.interviewId}@${planned}`,
      interviewId: stop.interviewId,
      checkIn,
      checkOut,
      nights,
      location: stop.location,
      tripIndex: trip.index,
    });
  }
  return out;
}

/** Interviews they drive to but asked to stay near the night before: one night, not part of any trip (tripIndex -1). */
export function localStays(local: Stop[]): Stay[] {
  return local
    .filter((s) => s.hotelNightBefore)
    .map((s) => {
      const day = s.mustArriveBy.slice(0, 10);
      const checkIn = addDays(day, -1);
      return { key: `${s.interviewId}@${checkIn}`, interviewId: s.interviewId, checkIn, checkOut: day, nights: 1, location: s.location, tripIndex: -1 };
    });
}

/** A typical nightly rate near a hospital, used for trip estimates until a hotel is picked. */
export const DEFAULT_NIGHTLY = 180;
