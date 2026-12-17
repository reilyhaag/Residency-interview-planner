import "server-only";
import { cache } from "react";
import { and, asc, eq, gt, ilike, inArray, like, or } from "drizzle-orm";
import { db } from "@/db";
import { apiCache, flightSelections, hotelSelections, rentalCars, type RentalCar, interviewEvents, interviews, invites, profiles, programs, users, type FlightSelection, type HotelSelection, type Interview, type InterviewEvent, type Program } from "@/db/schema";
import { airportByCode, type LatLng } from "@/lib/geo";
import { geocode, hasGoogleMaps, roadKey, roadTrips, searchHospitals } from "@/lib/google/maps";
import { inPersonEvents, pickProblem, planTrips, travelInterviews, type Home, type Leg, type Plan, type PlannerInterview } from "@/lib/itinerary";
import { MAJOR_AIRLINES, type Prefs, type SeasonFlight } from "@/lib/cards/recommend";
import { airportsTouched, type FlightOffer } from "@/lib/flights/types";
import { DEFAULT_FELLOWSHIP } from "@/lib/fellowships";
import { isAdmin } from "@/lib/signup";
import { DEFAULT_NIGHTLY, localStays, staysFor, type Stay } from "@/lib/stays";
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
    hotelNightBefore: r.interview.hotelNightBefore,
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
  /** Unpicked legs: the cheapest fare from a recent real search that makes it in time. */
  fareQuotes: Map<string, number>;
  stays: Stay[];
  hotelPicks: Map<string, HotelSelection>;
  /** Rental cars they've added, each tied to an interview on its trip. */
  rentals: RentalCar[];
  hasHome: boolean;
};

export async function getSeasonPlan(userId: string): Promise<SeasonPlan> {
  const t0 = Date.now();
  const [profile, rows, picks, hotels, rentals] = await Promise.all([
    getProfile(userId),
    listInterviews(userId),
    db.select().from(flightSelections).where(eq(flightSelections.userId, userId)),
    db.select().from(hotelSelections).where(eq(hotelSelections.userId, userId)),
    db.select().from(rentalCars).where(eq(rentalCars.userId, userId)),
  ]);
  const t1 = Date.now();
  await resolveLocations(rows);
  const t2 = Date.now();
  const planned = rows.map(toPlanner);
  const home: Home = { ...homeOf(profile), road: await roadLookup(homeOf(profile), planned) };
  const t3 = Date.now();
  const plan = planTrips(planned, home, new Set(picks.map((p) => p.legKey)));
  const flightPicks = new Map(picks.map((p) => [p.legKey, p]));
  const t4 = Date.now();
  const fareQuotes = await searchedFares(plan, flightPicks);
  const t5 = Date.now();
  if (t5 - t0 > 1500)
    console.warn(`[slow] season plan ${t5 - t0}ms: db ${t1 - t0}, locations ${t2 - t1}, roads ${t3 - t2}, plan ${t4 - t3}, fares ${t5 - t4}`);
  return {
    profile,
    rows,
    plan,
    legs: plan.trips.flatMap((t) => t.legs),
    picks: flightPicks,
    fareQuotes,
    stays: [...plan.trips.flatMap((t) => staysFor(t, flightPicks)), ...localStays(plan.local)],
    hotelPicks: new Map(hotels.map((h) => [h.stayKey, h])),
    rentals,
    hasHome: !!airportByCode(profile.homeAirport),
  };
}

/**
 * The season plan once per page render: the layout and the page (and anything else rendering) share it instead of
 * each building it again. Server actions and the helper call getSeasonPlan so they see their own changes.
 */
export const seasonPlan = cache(getSeasonPlan);

/** Flight and hotel picks, for checking them against the plan (lib/issues.ts). */
export const picksOf = (s: SeasonPlan): Picks => ({ flights: s.picks, hotels: s.hotelPicks, stays: s.stays });

/**
 * For legs not picked yet: the cheapest fare a real search (any user's, in the last three days) found on that route and
 * day that lands in time. Sample fares are never cached, so never used.
 */
async function searchedFares(plan: Plan, picks: Map<string, unknown>) {
  const out = new Map<string, number>();
  const legs = plan.trips.flatMap((t) => t.legs).filter((l) => l.mode === "fly" && !picks.has(l.key) && l.fromAirport && l.toAirport);
  if (!legs.length) return out;
  const dates = [...new Set(legs.map((l) => l.date))];
  const rows = await db
    .select()
    .from(apiCache)
    .where(and(or(...dates.map((d) => like(apiCache.key, `flights:%:${d}:%`))), gt(apiCache.fetchedAt, new Date(Date.now() - 3 * 86_400_000))));
  const stops = plan.trips.flatMap((t) => t.stops);
  for (const l of legs) {
    const fromStop = l.from.kind === "stop" ? stops.find((x) => x.interviewId === (l.from as { interviewId: string }).interviewId) : null;
    for (const r of rows) {
      const [, , from, to, date] = r.key.split(":");
      if (date !== l.date || !from.split(",").includes(l.fromAirport!) || !to.split(",").includes(l.toAirport!)) continue;
      for (const o of r.data as FlightOffer[])
        if (o.from === l.fromAirport && o.to === l.toAirport && !pickProblem(o, l, fromStop) && o.price < (out.get(l.key) ?? Infinity)) out.set(l.key, o.price);
    }
  }
  return out;
}

/** What an unpicked leg probably costs, and where the number came from. */
export function legFare(s: Pick<SeasonPlan, "picks" | "fareQuotes">, leg: Leg): { price: number; source: "picked" | "searched" | "estimate" } {
  const pick = s.picks.get(leg.key);
  if (pick) return { price: flightPrice(pick), source: "picked" };
  const q = s.fareQuotes.get(leg.key);
  return q != null ? { price: q, source: "searched" } : { price: estimatedFare(leg), source: "estimate" };
}

/** A rough one-way economy fare from distance, used only until a leg has been searched or picked. */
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
        ? { legKey: l.key, date: l.date, price: flightPrice(pick), airline: pick.offer.airline, departures: airportsTouched(pick.offer), picked: true }
        : { legKey: l.key, date: l.date, price: legFare(s, l).price, airline: null, departures: l.fromAirport ? [l.fromAirport] : [], picked: false };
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
    hotelSpend: s.stays.reduce((n, x) => n + stayCost(s, x), 0),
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
  const pick = s.hotelPicks.get(stay.key);
  if (pick?.paidPrice != null) return pick.paidPrice;
  if (h) return h.total ?? (h.nightly ?? DEFAULT_NIGHTLY) * stay.nights;
  return DEFAULT_NIGHTLY * stay.nights;
}

export type CostSummary = {
  airfare: number;
  hotels: number;
  /** Rental cars they've added (with a price). */
  cars: number;
  total: number;
  flights: number;
  flightsPicked: number;
  nights: number;
  stays: number;
  staysPicked: number;
  /** True when anything is a rough guess (a flight never searched, or a hotel not picked). */
  estimated: boolean;
};

/** Flights plus hotels, for the whole season or one trip. Picked flights and hotels at their price, the rest estimated. */
export function costOf(s: SeasonPlan, tripIndex?: number): CostSummary {
  const legs = s.legs.filter((l) => l.mode === "fly" && (tripIndex == null || l.tripIndex === tripIndex));
  const stays = s.stays.filter((x) => tripIndex == null || x.tripIndex === tripIndex);
  const fares = legs.map((l) => legFare(s, l));
  const airfare = fares.reduce((n, f) => n + f.price, 0);
  const hotels = stays.reduce((n, x) => n + stayCost(s, x), 0);
  const tripIds = tripIndex == null ? null : new Set(s.plan.trips[tripIndex]?.stops.map((x) => x.interviewId));
  const cars = s.rentals.filter((r) => !tripIds || tripIds.has(r.interviewId)).reduce((n, r) => n + (r.price ?? 0), 0);
  const flightsPicked = legs.filter((l) => s.picks.has(l.key)).length;
  const staysPicked = stays.filter((x) => s.hotelPicks.has(x.key)).length;
  return {
    airfare,
    hotels,
    cars,
    total: airfare + hotels + cars,
    flights: legs.length,
    flightsPicked,
    nights: stays.reduce((n, x) => n + x.nights, 0),
    stays: stays.length,
    staysPicked,
    estimated: fares.some((f) => f.source === "estimate") || staysPicked < stays.length,
  };
}

// ---------- Exact locations and real drive times ----------

/** Run `fn` over `items`, a few at a time (keeps Google calls polite). */
// A lookup that errors isn't cached, so without a pause it would be retried (and waited on) on every page load.
const failedLookups = new Map<string, number>();
async function eachLimited<T>(items: T[], n: number, fn: (x: T) => Promise<void>, id: (x: T) => string) {
  const now = Date.now();
  const queue = items.filter((x) => (failedLookups.get(id(x)) ?? 0) < now);
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) {
      const x = queue.shift()!;
      await fn(x).catch((e) => {
        failedLookups.set(id(x), Date.now() + 3_600_000);
        console.error("[locations]", e);
      });
    }
  }));
}

/**
 * Pins every interview to its real street address, so distances aren't city-to-city:
 * an interview with an address but no coordinates is geocoded; a program with no address yet is looked up
 * on Google Places (its hospital, in its city) and saved with the hospital's exact address and location.
 * Each lookup is cached and saved, so it happens once. Updates `rows` in place.
 */
async function resolveLocations(rows: InterviewRow[]) {
  if (!hasGoogleMaps()) return;
  const live = rows.filter((r) => r.interview.status !== "cancelled");
  await eachLimited(
    live.filter((r) => r.interview.address && r.interview.lat == null),
    4,
    async (r) => {
      const g = await geocode(r.interview.address!);
      if (!g) return;
      await db.update(interviews).set({ lat: g.lat, lng: g.lng }).where(eq(interviews.id, r.interview.id));
      Object.assign(r.interview, { lat: g.lat, lng: g.lng });
    },
    (r) => `i:${r.interview.id}`,
  );
  // Programs with no exact address yet. That includes ones pasted in while Google couldn't be reached: saved with
  // just the pasted name and no city or state, so they had no location and no flights at all.
  const programsToFind = new Map(
    live.filter((r) => r.interview.lat == null && !r.program.address && (r.program.state || r.program.lat == null)).map((r) => [r.program.id, r.program]),
  );
  await eachLimited([...programsToFind.values()], 4, async (p) => {
    const hits = await searchHospitals([p.hospital ?? p.name, p.city, p.state].filter(Boolean).join(", "));
    // Trust a hit only near where we expected the program (the same metro), so a same-named hospital elsewhere doesn't win.
    const near = (h: { lat: number; lng: number }) => p.lat == null || p.lng == null || Math.hypot(h.lat - p.lat, (h.lng - p.lng) * 0.8) < 0.5;
    const hit = hits.find(near);
    if (!hit) return;
    // Fill in a missing city and state too, so the program reads right and its time zone is known.
    const found = { address: hit.address, lat: hit.lat, lng: hit.lng, ...(p.state ? {} : { city: hit.city, state: hit.state, hospital: p.hospital ?? hit.name }) };
    await db.update(programs).set(found).where(eq(programs.id, p.id));
    for (const r of rows) if (r.program.id === p.id) Object.assign(r.program, found);
  }, (p) => `p:${p.id}`);
}

/**
 * Real road times (Google Routes) for every drive the planner might weigh: home to each interview and back, and
 * between interviews on consecutive dates. Looked up ahead (cached 30 days) so the planner stays synchronous.
 */
async function roadLookup(home: Home, planned: PlannerInterview[]): Promise<Home["road"]> {
  if (!hasGoogleMaps()) return undefined;
  const homeLoc = home.lat != null && home.lng != null ? { lat: home.lat, lng: home.lng } : airportByCode(home.airport);
  const locs = travelInterviews(planned)
    .filter((i) => i.lat != null && i.lng != null)
    .map((i) => ({ lat: i.lat!, lng: i.lng! }));
  const pairs: [LatLng, LatLng][] = [];
  if (homeLoc) for (const l of locs) pairs.push([homeLoc, l], [l, homeLoc]);
  for (let i = 1; i < locs.length; i++) pairs.push([locs[i - 1], locs[i]]);
  // Pairs over ~600 straight-line miles are flights either way: no need to ask for a road route.
  const drivable = pairs.filter(([a, b]) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 69 <= 600);
  const found = await roadTrips(drivable).catch(() => new Map());
  return (a, b) => found.get(roadKey(a, b)) ?? null;
}

/** A picked flight's cost: what they paid once they've entered it, else the fare when they picked it. */
export const flightPrice = (pick: Pick<FlightSelection, "paidPrice" | "offer">) => pick.paidPrice ?? pick.offer.price;
