// Turns a list of interviews into trips and legs. Pure (no database), so it is shared with the browser and tested.
import { airportByCode, distanceKm, kmToMiles, nearbyAirports, type LatLng } from "./geo";

/** One thing on an interview's schedule: the interview day, a pre-interview dinner, a tour, a second look. */
export type PlannerEvent = {
  kind: "interview" | "social" | "tour" | "second_look" | "other";
  date: string; // YYYY-MM-DD, local to the event
  startTime?: string | null; // HH:MM
  endTime?: string | null;
  inPerson: boolean;
};

export type PlannerInterview = {
  id: string;
  programName: string;
  city: string;
  state: string;
  status: string;
  lat: number | null;
  lng: number | null;
  airport?: string | null;
  events: PlannerEvent[];
  /**
   * How to get here from the interview before it. null: automatic (stay on the road only for back-to-back
   * days); true: stay on the road even with free days between; false: always go home in between.
   */
  continueFromPrevious?: boolean | null;
};

export type Home = {
  airport?: string | null;
  lat?: number | null;
  lng?: number | null;
  maxDriveHours?: number;
  /** Real driving between two exact places (Google Routes), looked up ahead of time; null to estimate. */
  road?: (from: LatLng, to: LatLng) => { hours: number; miles: number } | null;
};

/** Driving hours and miles between two places: the real road route when known, else ~1.25x the straight line. */
export function driveBetween(home: Home, a: LatLng, b: LatLng): { hours: number; miles: number; estimated: boolean } {
  const r = home.road?.(a, b);
  if (r) return { ...r, estimated: false };
  const straight = kmToMiles(distanceKm(a, b));
  return { hours: driveHoursFor(straight), miles: Math.round(straight * 1.25), estimated: true };
}

export type Stop = {
  interviewId: string;
  programName: string;
  city: string;
  state: string;
  /** First and last in-person days. */
  firstDate: string;
  lastDate: string;
  location: LatLng | null;
  airport: string | null;
  /** Latest local time to be in town: before the first in-person event, or the evening before the interview. */
  arriveBy: string; // YYYY-MM-DDTHH:MM
  /** Earliest local time to leave for the airport after the last in-person event. */
  freeFrom: string;
  /** When the last in-person event is a dinner or social: when they'd be free if they skipped it. */
  freeFromSkippingSocial: string | null;
  /** When the first in-person event starts and the last one ends, local (no travel buffers). */
  startAt: string;
  endAt: string;
  /** Kind of the first in-person event. */
  firstKind: PlannerEvent["kind"];
  /** Within driving distance of home base. */
  drivable: boolean;
};

export type LegEnd = { kind: "home" } | { kind: "stop"; interviewId: string };

export type Leg = {
  key: string; // "home>id", "id>id", "id>home": what a flight pick is saved under
  tripIndex: number;
  from: LegEnd;
  to: LegEnd;
  fromLabel: string;
  toLabel: string;
  fromAirport: string | null;
  toAirport: string | null;
  /** The day to search flights. */
  date: string;
  /** Local at the origin / destination. */
  earliestDepart: string;
  latestArrive: string;
  mode: "fly" | "drive";
  /** Driving miles between the two places (Google's road route when known, else estimated). */
  miles: number | null;
  /** Estimated driving hours (road miles at highway speed), for drive legs and for "could I drive this?". */
  driveHours: number | null;
};

export type Gap = {
  /** The interview after the gap; set continueFromPrevious on it to change the decision. */
  interviewId: string;
  freeDays: number;
  stayOnRoad: boolean;
  automatic: boolean;
};

export type Trip = { index: number; stops: Stop[]; legs: Leg[]; start: string; end: string };
/**
 * trips: away from home; gaps: each break between interviews and whether they stay out; local: drives from home;
 * unplaced: in-person interviews with no location or airport yet, so they can't be routed.
 */
export type Plan = { trips: Trip[]; gaps: Gap[]; local: Stop[]; unplaced: Stop[]; conflicts: Conflict[] };

/** Two in-person interviews whose times overlap: they can't both be attended as scheduled. */
export type Conflict = { a: string; b: string; date: string };

export const DEFAULT_MAX_DRIVE_HOURS = 4;

/** Road miles run ~1.25x the straight line; door to door averages ~55 mph on interstate trips. */
export const driveHoursFor = (straightMiles: number) => Math.round(((straightMiles * 1.25) / 55) * 10) / 10;

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** "YYYY-MM-DDTHH:MM" plus minutes, wall-clock (no time zone involved). */
export function addMinutes(local: string, minutes: number) {
  const d = new Date(`${local}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return d.toISOString().slice(0, 16);
}

const dateOf = (local: string) => local.slice(0, 10);
const timeOf = (local: string) => local.slice(11, 16);
const at = (date: string, time: string) => `${date}T${time}`;
const eventKey = (e: PlannerEvent) => e.date + (e.startTime ?? "00:00");

/** In-person events in order. */
export function inPersonEvents(i: Pick<PlannerInterview, "events">) {
  return i.events.filter((e) => e.inPerson).sort((a, b) => eventKey(a).localeCompare(eventKey(b)));
}

/** Interviews that need travel, in order: not cancelled, with at least one in-person event. */
export function travelInterviews<T extends PlannerInterview>(all: T[]): T[] {
  return all
    .filter((i) => i.status !== "cancelled" && inPersonEvents(i).length > 0)
    .sort((a, b) => eventKey(inPersonEvents(a)[0]).localeCompare(eventKey(inPersonEvents(b)[0])));
}

function homeLocation(home: Home): LatLng | null {
  if (home.lat != null && home.lng != null) return { lat: home.lat, lng: home.lng };
  return airportByCode(home.airport) ?? null;
}

export function toStop(i: PlannerInterview, home: Home): Stop {
  const events = inPersonEvents(i);
  const first = events[0];
  const last = events.at(-1)!;
  const location = i.lat != null && i.lng != null ? { lat: i.lat, lng: i.lng } : null;
  const airport = airportByCode(i.airport)?.iata ?? (location ? (nearbyAirports(location, 1)[0]?.iata ?? null) : null);
  // A dinner or tour with a time: be there 90 minutes early. An interview day: arrive the evening before.
  const arriveBy =
    first.kind === "interview" || !first.startTime
      ? first.kind === "interview"
        ? at(addDays(first.date, -1), "21:30")
        : at(first.date, "15:00")
      : addMinutes(at(first.date, first.startTime), -90);
  // Interview days usually wrap up mid-afternoon; allow two hours to get to the airport and through security.
  const endOf = (e: PlannerEvent) => at(e.date, e.endTime || (e.kind === "social" ? "21:00" : "16:00"));
  const freeFrom = addMinutes(endOf(last), 120);
  const core = events.filter((e) => e.kind !== "social");
  const freeFromSkippingSocial = last.kind === "social" && core.length ? addMinutes(endOf(core.at(-1)!), 120) : null;
  const startAt = at(first.date, first.startTime || (first.kind === "interview" ? "07:00" : first.kind === "social" ? "18:00" : "09:00"));
  const endAt = events.map(endOf).sort().at(-1)!;
  const homeLoc = homeLocation(home);
  const drive = homeLoc && location ? driveBetween(home, homeLoc, location) : null;
  const drivable = drive != null && drive.hours <= (home.maxDriveHours ?? DEFAULT_MAX_DRIVE_HOURS);
  return {
    interviewId: i.id,
    programName: i.programName,
    city: i.city,
    state: i.state,
    firstDate: first.date,
    lastDate: last.date,
    location,
    airport,
    arriveBy,
    freeFrom,
    freeFromSkippingSocial,
    startAt,
    endAt,
    firstKind: first.kind,
    drivable,
  };
}

export function planTrips(interviews: PlannerInterview[], home: Home): Plan {
  const list = travelInterviews(interviews);
  const homeLoc = homeLocation(home);
  const homeAirport = airportByCode(home.airport)?.iata ?? null;
  const maxDrive = home.maxDriveHours ?? DEFAULT_MAX_DRIVE_HOURS;

  // Group: back-to-back days stay on the road; a free day in between means going home, unless the applicant
  // said otherwise for that gap.
  const groups: Stop[][] = [];
  const gaps: Gap[] = [];
  const unplaced: Stop[] = [];
  // Overlapping in-person schedules, placed or not: no travel plan fixes these.
  const conflicts: Conflict[] = [];
  const all = list.map((iv) => toStop(iv, home));
  all.forEach((s, n) => {
    for (const prev of all.slice(0, n)) if (s.startAt < prev.endAt && prev.startAt < s.endAt) conflicts.push({ a: prev.interviewId, b: s.interviewId, date: s.firstDate });
  });
  const conflicting = (a: Stop, b: Stop) => conflicts.some((c) => (c.a === a.interviewId && c.b === b.interviewId) || (c.a === b.interviewId && c.b === a.interviewId));
  list.forEach((iv, n) => {
    const s = all[n];
    if (!s.location && !s.airport) {
      unplaced.push(s);
      return;
    }
    const g = groups.at(-1);
    const prev = g?.at(-1);
    if (!g || !prev) {
      groups.push([s]);
      return;
    }
    const freeDays = Math.max(0, daysBetween(prev.lastDate, s.firstDate) - 1);
    const automatic = iv.continueFromPrevious == null;
    // Driving distance from home either side: nothing to chain, they sleep at home.
    // Overlapping interviews never chain: there's no leg that gets them from one to the other.
    const stay = !s.drivable && !prev.drivable && !conflicting(prev, s) && (automatic ? freeDays === 0 : !!iv.continueFromPrevious);
    if (n > 0 && daysBetween(prev.lastDate, s.firstDate) >= 1) gaps.push({ interviewId: iv.id, freeDays, stayOnRoad: stay, automatic });
    if (stay) g.push(s);
    else groups.push([s]);
  });

  const local: Stop[] = [];
  const trips: Trip[] = [];
  let prevFree: string | null = null;
  for (const group of groups) {
    const busyUntil = prevFree;
    prevFree = group.at(-1)!.freeFrom;
    // Within driving distance of home: no trip to plan, they drive in (ground options cover the how).
    if (group.length === 1 && group[0].drivable) {
      local.push(group[0]);
      continue;
    }
    const tripIndex = trips.length;
    const legs: Leg[] = [];
    const first = group[0];
    const last = group.at(-1)!;

    const leg = (from: LegEnd, to: LegEnd, fromStop: Stop | null, toStop: Stop | null, window: { date: string; earliestDepart: string; latestArrive: string }) => {
      const fromAirport = fromStop ? fromStop.airport : homeAirport;
      const toAirport = toStop ? toStop.airport : homeAirport;
      const a = fromStop ? fromStop.location : homeLoc;
      const b = toStop ? toStop.location : homeLoc;
      const road = a && b ? driveBetween(home, a, b) : null;
      const miles = road ? road.miles : null;
      const driveHours = road ? road.hours : null;
      const drive = (driveHours != null && driveHours <= maxDrive) || (!!fromAirport && fromAirport === toAirport);
      legs.push({
        key: `${from.kind === "home" ? "home" : from.interviewId}>${to.kind === "home" ? "home" : to.interviewId}`,
        tripIndex,
        from,
        to,
        fromLabel: fromStop ? `${fromStop.programName} (${fromStop.city})` : "Home",
        toLabel: toStop ? `${toStop.programName} (${toStop.city})` : "Home",
        fromAirport,
        toAirport,
        ...window,
        mode: drive ? "drive" : "fly",
        miles,
        driveHours,
      });
    };

    // Out: travel on the day they need to arrive, any time before arriveBy, but not before the previous
    // interview (a local one, the same day) is over.
    const outDate = dateOf(first.arriveBy);
    const dayStart = at(outDate, "06:00");
    leg({ kind: "home" }, { kind: "stop", interviewId: first.interviewId }, null, first, {
      date: outDate,
      earliestDepart: busyUntil && busyUntil > dayStart ? busyUntil : dayStart,
      latestArrive: first.arriveBy,
    });

    // Between interviews: leave once free, arrive in time for the next. Same evening when there's time,
    // otherwise the next morning.
    for (let k = 0; k + 1 < group.length; k++) {
      const a = group[k];
      const b = group[k + 1];
      const freeDate = dateOf(a.freeFrom);
      const dueDate = dateOf(b.arriveBy);
      const windowOn = (date: string) => ({
        date,
        earliestDepart: date === freeDate ? a.freeFrom : at(date, "06:00"),
        latestArrive: date === dueDate ? b.arriveBy : at(date, "23:59"),
      });
      const sameDayOk = timeOf(a.freeFrom) <= "19:00" && freeDate <= dueDate;
      let date = sameDayOk ? freeDate : addDays(freeDate, 1);
      if (date > dueDate) date = dueDate;
      if (date < freeDate) date = freeDate; // due before they're free: overlapping or too close; flagged as an issue
      leg({ kind: "stop", interviewId: a.interviewId }, { kind: "stop", interviewId: b.interviewId }, a, b, windowOn(date));
      // An evening too short for the flight, with a free day before the next one: fly the next morning instead.
      const tried = legs.at(-1)!;
      if (date === freeDate && date < dueDate && windowTooShort(tried)) {
        legs.pop();
        leg({ kind: "stop", interviewId: a.interviewId }, { kind: "stop", interviewId: b.interviewId }, a, b, windowOn(addDays(date, 1)));
      }
    }

    // Home: the same evening if the day ends early enough and a flight fits before midnight (flying east loses
    // hours), otherwise the next morning. Nothing is due at home, so this leg is never too tight.
    const homeOn = (date: string) => ({
      date,
      earliestDepart: date === dateOf(last.freeFrom) ? last.freeFrom : at(date, "06:00"),
      latestArrive: at(date, "23:59"),
    });
    const sameEvening = timeOf(last.freeFrom) <= "19:30";
    leg({ kind: "stop", interviewId: last.interviewId }, { kind: "home" }, last, null, homeOn(sameEvening ? dateOf(last.freeFrom) : addDays(dateOf(last.freeFrom), 1)));
    if (sameEvening && windowTooShort(legs.at(-1)!)) {
      legs.pop();
      leg({ kind: "stop", interviewId: last.interviewId }, { kind: "home" }, last, null, homeOn(addDays(dateOf(last.freeFrom), 1)));
    }

    trips.push({ index: tripIndex, stops: group, legs, start: legs[0].date, end: legs.at(-1)!.date });
  }
  return { trips, gaps, local, unplaced, conflicts };
}

/**
 * Whether a flying leg's window is shorter than the flight itself (see flightClockMinutes). Those legs need an
 * overnight flight, or don't work as scheduled; interview dates are fixed, so the fix is always in the travel.
 */
export function windowTooShort(leg: Pick<Leg, "earliestDepart" | "latestArrive" | "mode" | "fromAirport" | "toAirport">) {
  const need = flightClockMinutes(leg);
  if (leg.mode !== "fly" || need == null) return false;
  const window = (Date.parse(`${leg.latestArrive}:00Z`) - Date.parse(`${leg.earliestDepart}:00Z`)) / 60000;
  return window < need;
}

/**
 * Minutes on the clock from leaving the origin to landing, local to local: block time from distance plus the
 * clock change between the airports (15° of longitude per hour). Null when an airport is unknown.
 */
export function flightClockMinutes(leg: Pick<Leg, "fromAirport" | "toAirport">) {
  const a = airportByCode(leg.fromAirport);
  const b = airportByCode(leg.toAirport);
  if (!a || !b) return null;
  const block = 40 + distanceKm(a, b) / 12.5; // taxi + ~750 km/h
  const clock = Math.round((b.lng - a.lng) / 15) * 60;
  return Math.round(block + clock);
}

/** Overnight flights land around 6 am local; from there, an hour or so to the hospital. */
export const REDEYE_LANDS = "06:00";
export const AIRPORT_TO_EVENT_MIN = 90;

/** Whether an offer fits a leg's window (local times compare as strings). */
export function fitsWindow(o: { departLocal: string; arriveLocal: string }, leg: Pick<Leg, "earliestDepart" | "latestArrive">) {
  return o.departLocal >= leg.earliestDepart && o.arriveLocal <= leg.latestArrive;
}

/**
 * Best offers first: ones that fit the window, then by a blend of price and time (an hour of travel is worth
 * about $40 to a busy applicant) plus the risk of being stranded, nonstops nudged ahead, preferred airlines nudged ahead, avoided airlines last.
 */
export function rankOffers<T extends { price: number; durationMin: number; stops: number; airline: string; departLocal: string; arriveLocal: string }>(
  offers: T[],
  leg: Pick<Leg, "earliestDepart" | "latestArrive">,
  preferredAirlines: string[] = [],
  avoidedAirlines: string[] = [],
  /** Dollars added for risk (see flights/risk.ts): cancellations, bumps and missed connections. */
  extraCost: (o: T) => number = () => 0,
): (T & { fits: boolean; score: number })[] {
  return offers
    .map((o) => {
      const fits = fitsWindow(o, leg);
      const score = o.price + extraCost(o) + (o.durationMin / 60) * 40 + o.stops * 35 - (preferredAirlines.includes(o.airline) ? 40 : 0) + (avoidedAirlines.includes(o.airline) ? 5_000 : 0) + (fits ? 0 : 10_000);
      return { ...o, fits, score };
    })
    .sort((a, b) => a.score - b.score);
}
