import "server-only";
import { and, asc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { flightSelections, hotelSelections, interviewEvents, interviews, invites, profiles, programs, users, type FlightSelection, type HotelSelection, type Interview, type InterviewEvent, type Program } from "@/db/schema";
import { airportByCode } from "@/lib/geo";
import { inPersonEvents, planTrips, type Home, type Leg, type Plan, type PlannerInterview } from "@/lib/itinerary";
import { MAJOR_AIRLINES, type Prefs, type SeasonFlight } from "@/lib/cards/recommend";
import { airportsTouched } from "@/lib/flights/types";
import { DEFAULT_FELLOWSHIP } from "@/lib/fellowships";
import { isAdmin } from "@/lib/signup";
import { DEFAULT_NIGHTLY, staysFor, type Stay } from "@/lib/stays";
import type { Picks } from "@/lib/issues";

export type Profile = typeof profiles.$inferSelect;

export const DEFAULT_PROFILE: Omit<Profile, "userId" | "updatedAt"> = {
  fellowshipType: DEFAULT_FELLOWSHIP,
  homeAirport: null,
  homeAddress: null,
  homeLat: null,
  homeLng: null,
  cabin: "economy",
  maxStops: 1,
  maxDriveHours: 4,
  checkedBags: 0,
  maxAnnualFee: 1000,
  loungeVisitValue: 40,
  loungeGuests: 0,
  ownedCards: [],
  welcomeOffers: {},
  preferredAirlines: [],
  avoidedAirlines: [],
};

export async function getProfile(userId: string): Promise<Profile> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  return row ?? { userId, updatedAt: new Date(0), ...DEFAULT_PROFILE };
}

export const homeOf = (p: Profile): Home => ({ airport: p.homeAirport, lat: p.homeLat, lng: p.homeLng, maxDriveHours: p.maxDriveHours });

export type InterviewRow = { interview: Interview; program: Program; events: InterviewEvent[] };

const eventKey = (e: InterviewEvent) => e.date + (e.startTime ?? "");

/** The interview day itself (not the dinner the night before), or the first event when there's no interview day. */
export const interviewDay = (events: Pick<InterviewEvent, "kind" | "date" | "startTime" | "endTime" | "inPerson">[]) =>
  events.find((e) => e.kind === "interview") ?? events[0];

/** This person's interviews with their program and events, in date order (undated last). */
export async function listInterviews(userId: string): Promise<InterviewRow[]> {
  const rows = await db
    .select({ interview: interviews, program: programs })
    .from(interviews)
    .innerJoin(programs, eq(programs.id, interviews.programId))
    .where(eq(interviews.userId, userId));
  if (!rows.length) return [];
  const events = await db
    .select()
    .from(interviewEvents)
    .where(inArray(interviewEvents.interviewId, rows.map((r) => r.interview.id)))
    .orderBy(asc(interviewEvents.date), asc(interviewEvents.startTime));
  const byInterview = new Map<string, InterviewEvent[]>();
  for (const e of events) byInterview.set(e.interviewId, [...(byInterview.get(e.interviewId) ?? []), e]);
  return rows
    .map((r) => ({ ...r, events: byInterview.get(r.interview.id) ?? [] }))
    .sort((a, b) => {
      const da = interviewDay(a.events) as InterviewEvent | undefined;
      const db_ = interviewDay(b.events) as InterviewEvent | undefined;
      return (da ? eventKey(da) : "9999").localeCompare(db_ ? eventKey(db_) : "9999");
    });
}

export async function getInterview(userId: string, id: string): Promise<InterviewRow | null> {
  const [row] = await db
    .select({ interview: interviews, program: programs })
    .from(interviews)
    .innerJoin(programs, eq(programs.id, interviews.programId))
    .where(and(eq(interviews.id, id), eq(interviews.userId, userId)));
  if (!row) return null;
  const events = await db.select().from(interviewEvents).where(eq(interviewEvents.interviewId, id)).orderBy(asc(interviewEvents.date), asc(interviewEvents.startTime));
  return { ...row, events };
}

/** Where the interview happens: its own address if set, else the program's hospital. */
export function toPlanner(r: InterviewRow): PlannerInterview {
  return {
    id: r.interview.id,
    programName: shortName(r.program),
    city: r.program.city,
    state: r.program.state,
    status: r.interview.status,
    lat: r.interview.lat ?? r.program.lat,
    lng: r.interview.lng ?? r.program.lng,
    airport: r.interview.airport,
    continueFromPrevious: r.interview.continueFromPrevious,
    events: r.events.map((e) => ({ kind: e.kind, date: e.date, startTime: e.startTime, endTime: e.endTime, inPerson: e.inPerson })),
  };
}

/** Program names are long ("Albert Einstein / Montefiore Medical Center"); lists use the part before the slash. */
export const shortName = (p: Pick<Program, "name">) => p.name.split(" / ")[0].replace(/ \(.*\)$/, "");

export type SeasonPlan = {
  profile: Profile;
  rows: InterviewRow[];
  plan: Plan;
  legs: Leg[];
  picks: Map<string, FlightSelection>;
  stays: Stay[];
  hotelPicks: Map<string, HotelSelection>;
  hasHome: boolean;
};

export async function getSeasonPlan(userId: string): Promise<SeasonPlan> {
  const [profile, rows, picks, hotels] = await Promise.all([
    getProfile(userId),
    listInterviews(userId),
    db.select().from(flightSelections).where(eq(flightSelections.userId, userId)),
    db.select().from(hotelSelections).where(eq(hotelSelections.userId, userId)),
  ]);
  const plan = planTrips(rows.map(toPlanner), homeOf(profile));
  return {
    profile,
    rows,
    plan,
    legs: plan.trips.flatMap((t) => t.legs),
    picks: new Map(picks.map((p) => [p.legKey, p])),
    stays: plan.trips.flatMap(staysFor),
    hotelPicks: new Map(hotels.map((h) => [h.stayKey, h])),
    hasHome: !!airportByCode(profile.homeAirport),
  };
}

/** Flight and hotel picks, for checking them against the plan (lib/issues.ts). */
export const picksOf = (s: SeasonPlan): Picks => ({ flights: s.picks, hotels: s.hotelPicks, stays: s.stays });

/** A typical one-way economy fare for an unpicked leg: distance-based, only to size up cards before picking. */
export function estimatedFare(leg: Leg) {
  const a = airportByCode(leg.fromAirport);
  const b = airportByCode(leg.toAirport);
  if (!a || !b) return 250;
  const miles = Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180))) * 69;
  return Math.round(Math.min(650, 90 + miles * 0.11));
}

/** Every flight leg as the card recommender sees it: picked offers, or estimates for legs not picked yet. */
export function seasonFlights(s: SeasonPlan): SeasonFlight[] {
  return s.legs
    .filter((l) => l.mode === "fly")
    .map((l) => {
      const pick = s.picks.get(l.key);
      return pick
        ? { legKey: l.key, date: l.date, price: pick.offer.price, airline: pick.offer.airline, departures: airportsTouched(pick.offer), picked: true }
        : { legKey: l.key, date: l.date, price: estimatedFare(l), airline: null, departures: l.fromAirport ? [l.fromAirport] : [], picked: false };
    });
}

/** Card-recommendation assumptions from their profile, plus the season's travel spend (flights and hotels). */
export function cardPrefs(s: SeasonPlan): Prefs {
  const p = s.profile;
  const flights = seasonFlights(s);
  const airlineOptions = (p.preferredAirlines.length ? p.preferredAirlines : MAJOR_AIRLINES).filter((a) => !p.avoidedAirlines.includes(a));
  return {
    checkedBags: p.checkedBags,
    loungeVisitValue: p.loungeVisitValue,
    maxAnnualFee: p.maxAnnualFee,
    ownedCards: p.ownedCards,
    airlineOptions,
    loungeGuests: p.loungeGuests,
    welcomeOffers: p.welcomeOffers,
    seasonSpend: flights.reduce((n, f) => n + f.price, 0) + s.stays.reduce((n, x) => n + stayCost(s, x), 0),
  };
}

/**
 * Programs this person sees: seeded ones of their fellowship type, plus any they added themselves. Seeded means
 * source = 'seed' (not "no creator"): a deleted account's own programs lose their creator but stay private.
 */
async function visibleWhere(userId: string) {
  const { fellowshipType } = await getProfile(userId);
  return or(and(eq(programs.source, "seed"), eq(programs.specialty, fellowshipType)), eq(programs.createdBy, userId));
}

/** Whether this person may use a program: a seeded one (any fellowship type) or one they added. */
export async function canUseProgram(userId: string, programId: string) {
  const [p] = await db
    .select({ id: programs.id })
    .from(programs)
    .where(and(eq(programs.id, programId), or(eq(programs.source, "seed"), eq(programs.createdBy, userId))));
  return !!p;
}

export async function searchPrograms(userId: string, q: string, limit = 12): Promise<Program[]> {
  const term = `%${q.trim().replace(/[%_]/g, "")}%`;
  return db
    .select()
    .from(programs)
    .where(
      and(
        await visibleWhere(userId),
        q.trim() ? or(ilike(programs.name, term), ilike(programs.hospital, term), ilike(programs.city, term), ilike(programs.state, term), ilike(programs.id, term)) : undefined,
      ),
    )
    .orderBy(asc(programs.name))
    .limit(limit);
}

/** Seeded programs of this person's fellowship type plus the ones they added. */
export async function visiblePrograms(userId: string): Promise<Program[]> {
  return db.select().from(programs).where(await visibleWhere(userId)).orderBy(asc(programs.name));
}

export { inPersonEvents };

/** For the admin: everyone invited, and whether they've signed up yet. */
export async function listPeople(): Promise<{ email: string; status: "member" | "invited"; since: string; admin?: boolean }[]> {
  const [members, invited] = await Promise.all([db.select({ email: users.email }).from(users), db.select().from(invites).orderBy(asc(invites.createdAt))]);
  const memberSet = new Set(members.map((m) => (m.email ?? "").toLowerCase()));
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return [
    ...members.filter((m) => m.email).map((m) => ({ email: m.email!, status: "member" as const, since: "", admin: isAdmin(m.email) })),
    ...invited.filter((i) => !memberSet.has(i.email)).map((i) => ({ email: i.email, status: "invited" as const, since: `Invited ${fmt(i.createdAt)}` })),
  ];
}

/** Hotel cost for a stay: the picked hotel's total (or nightly x nights), else a typical rate. */
export function stayCost(s: SeasonPlan, stay: Stay) {
  const h = s.hotelPicks.get(stay.key)?.hotel;
  if (h) return h.total ?? (h.nightly ?? DEFAULT_NIGHTLY) * stay.nights;
  return DEFAULT_NIGHTLY * stay.nights;
}
