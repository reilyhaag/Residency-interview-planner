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
  /** Driving in from home but staying nearby the night before (an early start). */
  hotelNightBefore?: boolean;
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
  /**
   * When to aim to be in town: the night before an interview day, or LAND_BEFORE_MIN before a first event with a
   * time. A target, not a deadline: it picks the day to search and the hotel nights, and flights landing by it rank
   * a little higher.
   */
  arriveBy: string; // YYYY-MM-DDTHH:MM
  /** The hard deadline: landed LAND_BEFORE_MIN before the first event that isn't an optional dinner. Never before arriveBy. */
  mustArriveBy: string;
  /** What mustArriveBy is for: the interview, a tour, or a dinner when that's all there is. */
  mustArriveFor: PlannerEvent["kind"];
  /** False when that event has no start time (mustArriveBy is then 3 pm that day). */
  mustArriveTimed: boolean;
  /** Optional events (dinners) when there's also an interview: flights can skip them, and are flagged when they do. */
  optional: OptionalEvent[];
  hotelNightBefore?: boolean;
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

export type OptionalEvent = { kind: PlannerEvent["kind"]; start: string; end: string };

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
  /** Local at the origin / destination. latestArrive is the target (Stop.arriveBy); mustArrive the hard deadline. */
  earliestDepart: string;
  latestArrive: string;
  /**
   * The last moment landing still makes it: heading to an interview, Stop.mustArriveBy; heading home with an interview
   * near home next (homeFor), in time to drive to it. Otherwise null.
   */
  mustArrive: string | null;
  /** Going home: the interview near home they need to get to next, when it sets mustArrive. */
  homeFor?: string;
  /** Optional events at each end: leaving before one ends, or landing too late for one, skips it. */
  optionalFrom: OptionalEvent[];
  optionalTo: OptionalEvent[];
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
/** When an event likely starts: its time, else 7 am for an interview, 6 pm for a dinner, 9 am otherwise. */
const likelyStart = (e: PlannerEvent) => e.startTime || (e.kind === "interview" ? "07:00" : e.kind === "social" ? "18:00" : "09:00");
const eventKey = (e: PlannerEvent) => e.date + likelyStart(e);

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
  // Interview days usually wrap up mid-afternoon; allow two hours to get to the airport and through security.
  const endOf = (e: PlannerEvent) => at(e.date, e.endTime || (e.kind === "social" ? "21:00" : "16:00"));
  const latestEnd = (es: PlannerEvent[]) => es.map(endOf).sort().at(-1)!;
  const freeFrom = addMinutes(latestEnd(events), 120);
  const startOf = (e: PlannerEvent) => at(e.date, likelyStart(e));
  // What they must be there for: the interview. Tours, second looks and dinners are optional around it; with no
  // interview, the first tour or second look, and a dinner only when that's all there is.
  const interviews = events.filter((e) => e.kind === "interview");
  const nonSocial = events.filter((e) => e.kind !== "social");
  const core = interviews.length ? interviews : nonSocial;
  const required = (core.length ? core : events)[0];
  const mustArriveTimed = required.kind === "interview" || !!required.startTime;
  // Land LAND_BEFORE_MIN before it; an untimed tour or second look: by 3 pm that day.
  const mustArriveBy = mustArriveTimed ? addMinutes(startOf(required), -LAND_BEFORE_MIN) : at(required.date, "15:00");
  // The target: the night before an interview day or a morning event; otherwise the deadline itself. Dinners never set it.
  const morning = mustArriveTimed && timeOf(startOf(required)) < "12:00";
  const arriveBy = required.kind === "interview" || morning ? at(addDays(required.date, -1), "23:59") : mustArriveBy;
  const optional = core.length ? events.filter((e) => !core.includes(e)).map((e) => ({ kind: e.kind, start: startOf(e), end: endOf(e) })) : [];
  // Leaving once the required events are over, skipping optional ones after them.
  const coreFree = core.length ? addMinutes(latestEnd(core), 120) : null;
  const freeFromSkippingSocial = coreFree && coreFree < freeFrom ? coreFree : null;
  // For overlaps: only what they must attend (an optional event clashing with another interview can be skipped).
  const startAt = startOf(required);
  const endAt = latestEnd(core.length ? core : events);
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
    mustArriveBy,
    mustArriveFor: required.kind,
    mustArriveTimed,
    hotelNightBefore: !!i.hotelNightBefore,
    optional,
    freeFrom,
    freeFromSkippingSocial,
    startAt,
    endAt,
    firstKind: first.kind,
    drivable,
  };
}

/** The earliest they can leave a stop on a day: skipping optional events after the interview when that's the same day. */
const leaveAt = (s: Stop, date: string) => (s.freeFromSkippingSocial && dateOf(s.freeFromSkippingSocial) === date ? s.freeFromSkippingSocial : s.freeFrom);

/**
 * `pickedLegs`: keys of legs they've picked a flight for. A flight picked straight from one interview to the next
 * keeps the two on one trip (unless they said to go home in between), even when the times look like they overlap:
 * they've found a way to make both.
 */
export function planTrips(interviews: PlannerInterview[], home: Home, pickedLegs: Set<string> = new Set()): Plan {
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
    for (const prev of all.slice(0, n))
      if (s.startAt < prev.endAt && prev.startAt < s.endAt && !pickedLegs.has(`${prev.interviewId}>${s.interviewId}`))
        conflicts.push({ a: prev.interviewId, b: s.interviewId, date: s.firstDate });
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
    const flownBetween = pickedLegs.has(`${prev.interviewId}>${s.interviewId}`);
    const stay =
      !s.drivable && !prev.drivable && !conflicting(prev, s) && (automatic ? freeDays === 0 || flownBetween : !!iv.continueFromPrevious);
    if (n > 0 && daysBetween(prev.lastDate, s.firstDate) >= 1) gaps.push({ interviewId: iv.id, freeDays, stayOnRoad: stay, automatic });
    if (stay) g.push(s);
    else groups.push([s]);
  });

  const local: Stop[] = [];
  const trips: Trip[] = [];
  // A local (driven) interview just before a trip: don't leave until it's over.
  let prevLocalFree: string | null = null;
  for (const [gi, group] of groups.entries()) {
    const busyUntil = prevLocalFree;
    // Within driving distance of home: no trip to plan, they drive in (ground options cover the how).
    if (group.length === 1 && group[0].drivable) {
      local.push(group[0]);
      prevLocalFree = group[0].freeFromSkippingSocial ?? group[0].freeFrom;
      continue;
    }
    prevLocalFree = null;
    const tripIndex = trips.length;
    const legs: Leg[] = [];
    const first = group[0];
    const last = group.at(-1)!;

    const leg = (
      from: LegEnd,
      to: LegEnd,
      fromStop: Stop | null,
      toStop: Stop | null,
      { mustArrive, homeFor, ...window }: { date: string; earliestDepart: string; latestArrive: string; mustArrive?: string; homeFor?: string },
    ) => {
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
        mustArrive: mustArrive ?? (toStop ? toStop.mustArriveBy : null),
        ...(homeFor ? { homeFor } : {}),
        optionalFrom: fromStop?.optional ?? [],
        optionalTo: toStop?.optional ?? [],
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
        // Skipping a dinner at the end is allowed (and flagged); missing the next interview is not.
        earliestDepart: date === freeDate ? leaveAt(a, date) : at(date, "06:00"),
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
      } else if (date === freeDate && date === dueDate && windowTooShort(tried)) {
        // Nothing lands that night, but the next interview isn't until later the next day: a morning flight that still
        // makes it beats a red-eye (and the night is spent at the hotel they're already in).
        const morning = { date: addDays(date, 1), earliestDepart: at(addDays(date, 1), "06:00"), latestArrive: b.mustArriveBy };
        if (dateOf(b.mustArriveBy) === morning.date && !windowTooShort({ ...tried, ...morning })) {
          legs.pop();
          leg({ kind: "stop", interviewId: a.interviewId }, { kind: "stop", interviewId: b.interviewId }, a, b, morning);
        }
      }
    }

    // Home: the same evening if the day ends early enough and a flight fits before midnight (flying east loses
    // hours), otherwise the next morning. An interview near home right after sets a deadline: land in time to drive
    // to it (skipping optional events here if that's what it takes).
    const next = groups[gi + 1];
    const nextLocal = next && next.length === 1 && next[0].drivable ? next[0] : null;
    const toNext = nextLocal?.location && homeLoc ? driveBetween(home, homeLoc, nextLocal.location) : null;
    const homeDue = nextLocal ? addMinutes(nextLocal.startAt, -Math.round((toNext?.hours ?? 1) * 60) - 60) : null;
    const homeOn = (date: string) => ({
      date,
      earliestDepart: date === dateOf(last.freeFrom) ? leaveAt(last, date) : at(date, "06:00"),
      latestArrive: homeDue && dateOf(homeDue) === date ? homeDue : at(date, "23:59"),
      ...(homeDue && nextLocal ? { mustArrive: homeDue, homeFor: nextLocal.interviewId } : {}),
    });
    const sameEvening = timeOf(last.freeFrom) <= "19:30";
    const homeLeg = (date: string) => leg({ kind: "stop", interviewId: last.interviewId }, { kind: "home" }, last, null, homeOn(date));
    const freeDay = dateOf(last.freeFrom);
    homeLeg(sameEvening ? freeDay : addDays(freeDay, 1));
    const tried = legs.at(-1)!;
    // Too late for what's next at home: fly that evening instead.
    if (homeDue && tried.date !== freeDay && (tried.date > dateOf(homeDue) || windowTooShort(tried))) {
      legs.pop();
      homeLeg(freeDay);
    } else if (sameEvening && windowTooShort(tried)) {
      legs.pop();
      homeLeg(addDays(freeDay, 1));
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

/** Land at least this long before the interview starts: deplane, get a car, get there. */
export const LAND_BEFORE_MIN = 75;

/** Each optional dinner a flight skips: flagged, and nudged behind flights that keep it. */
export const MISSED_OPTIONAL_COST = 75;

/** Optional events (dinners) a flight would make them miss: landing too late for one, or leaving before one ends. */
export function missedOptional(o: { departLocal: string; arriveLocal: string }, leg: Pick<Leg, "optionalFrom" | "optionalTo">) {
  return [
    ...leg.optionalTo.filter((e) => o.arriveLocal > addMinutes(e.start, -LAND_BEFORE_MIN)),
    // Same two hours to the airport as freeFrom. Dinners already over by departure don't count.
    ...leg.optionalFrom.filter((e) => o.departLocal < addMinutes(e.end, 120)),
  ];
}

/** Whether an offer fits a leg: leaves once they're free and lands by the hard deadline (local times compare as strings). */
/**
 * What's actually wrong with a picked flight, if anything: it lands after the deadline (LAND_BEFORE_MIN before the
 * interview), or it leaves before the interview it's leaving from is over. Anything else is the applicant's call.
 */
export function pickProblem(
  o: { departLocal: string; arriveLocal: string },
  leg: Pick<Leg, "mustArrive">,
  fromStop?: Pick<Stop, "freeFrom" | "freeFromSkippingSocial"> | null,
): { kind: "late"; by: string } | { kind: "early"; until: string } | null {
  if (leg.mustArrive && o.arriveLocal > leg.mustArrive) return { kind: "late", by: leg.mustArrive };
  const over = fromStop ? addMinutes(fromStop.freeFromSkippingSocial ?? fromStop.freeFrom, -120) : null;
  if (over && o.departLocal < over) return { kind: "early", until: over };
  return null;
}

/**
 * Whether a leg needs a look: its picked flight lands too late or leaves mid-interview, or, with nothing picked,
 * no flight at all is fast enough to make it.
 */
export function legNeedsLook(
  leg: Leg,
  stops: Pick<Stop, "interviewId" | "freeFrom" | "freeFromSkippingSocial">[],
  pick?: { offer: { departLocal: string; arriveLocal: string }; riskAccepted?: boolean } | null,
) {
  // A tight flight they've chosen to take anyway: noted on the leg, not a warning.
  if (pick?.riskAccepted) return false;
  if (pick) return pickProblem(pick.offer, leg, leg.from.kind === "stop" ? stops.find((x) => x.interviewId === (leg.from as { interviewId: string }).interviewId) : null) != null;
  return leg.mode === "fly" && windowTooShort({ ...leg, latestArrive: leg.mustArrive ?? leg.latestArrive });
}

/**
 * Minutes between landing and the interview it's for (negative when it lands after it starts). Null for a leg home
 * or an untimed event.
 */
export function landingSlack(o: { arriveLocal: string }, leg: Pick<Leg, "mustArrive" | "to">) {
  if (!leg.mustArrive || leg.to.kind !== "stop") return null;
  return (Date.parse(`${addMinutes(leg.mustArrive, LAND_BEFORE_MIN)}:00Z`) - Date.parse(`${o.arriveLocal}:00Z`)) / 60000;
}

export function fitsWindow(o: { departLocal: string; arriveLocal: string }, leg: Pick<Leg, "earliestDepart" | "latestArrive"> & { mustArrive?: string | null }) {
  return o.departLocal >= leg.earliestDepart && o.arriveLocal <= (leg.mustArrive ?? leg.latestArrive);
}

/**
 * Best offers first: ones without a real problem (see pickProblem; by default, ones in the leg's window), then by
 * a blend of price and time (an hour of travel is worth about $40 to a busy applicant), the estimated disruption
 * risk, skipped optional events, nonstops and preferred airlines nudged ahead, avoided airlines last.
 */
export function rankOffers<T extends { price: number; durationMin: number; stops: number; airline: string; departLocal: string; arriveLocal: string }>(
  offers: T[],
  leg: Pick<Leg, "earliestDepart" | "latestArrive"> & Partial<Pick<Leg, "mustArrive" | "optionalFrom" | "optionalTo">>,
  preferredAirlines: string[] = [],
  avoidedAirlines: string[] = [],
  /** Dollars added for risk (see flights/risk.ts): cancellations, bumps and missed connections. */
  extraCost: (o: T) => number = () => 0,
  /** True when an offer has a real problem; defaults to being outside the leg's window. */
  hasProblem: (o: T) => boolean = (o) => !fitsWindow(o, leg),
): (T & { fits: boolean; score: number })[] {
  return offers
    .map((o) => {
      const fits = !hasProblem(o);
      const skipped = missedOptional(o, { optionalFrom: leg.optionalFrom ?? [], optionalTo: leg.optionalTo ?? [] }).length * MISSED_OPTIONAL_COST;
      const score = o.price + extraCost(o) + skipped + (o.durationMin / 60) * 40 + o.stops * 35 - (preferredAirlines.includes(o.airline) ? 40 : 0) + (avoidedAirlines.includes(o.airline) ? 5_000 : 0) + (fits ? 0 : 10_000);
      return { ...o, fits, score };
    })
    .sort((a, b) => a.score - b.score);
}
