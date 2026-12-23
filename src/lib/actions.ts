"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/auth";
import { db } from "@/db";
import { flightSelections, hotelSelections, interviewEvents, interviews, invites, profiles, programs, rentalCars, users, verificationTokens } from "@/db/schema";
import type { HotelOption } from "@/lib/hotel-types";
import { bigButtonEmail, sendEmail } from "@/lib/email";
import { isAdmin } from "@/lib/signup";
import { isFellowshipType } from "@/lib/fellowships";
import { matchProgram } from "@/lib/agenda";
import { parseAgendaTable, type AgendaItem } from "@/lib/agenda-table";
import { extractAgendaWithClaude } from "@/lib/agenda-ai";
import { airportByCode } from "@/lib/geo";
import { geocode, searchHospitals } from "@/lib/google/maps";
import { canUseProgram, DEFAULT_PROFILE, getProfile, getSeasonPlan, visiblePrograms } from "@/lib/data";
import { spend } from "@/lib/usage";
import { trustedHotel, trustedOffer } from "@/lib/verify-picks";
import { placeStrayFlight } from "@/lib/issues";
import { AIRLINE_NAME } from "@/lib/cards/catalog";
import type { FlightOffer } from "@/lib/flights/types";
import { CARDS } from "@/lib/cards/catalog";

/** Form text, trimmed and capped: no field needs more than a long note. */
const MAX_TEXT = 4000;
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim().slice(0, MAX_TEXT);
const optional = (fd: FormData, k: string) => str(fd, k) || null;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const time = (fd: FormData, k: string) => (TIME.test(str(fd, k)) ? str(fd, k) : null);

function refresh() {
  for (const p of ["/", "/interviews", "/trips", "/flights", "/cards", "/settings"]) revalidatePath(p);
}

async function ownInterview(userId: string, id: string) {
  const [row] = await db.select({ id: interviews.id }).from(interviews).where(and(eq(interviews.id, id), eq(interviews.userId, userId)));
  if (!row) throw new Error("Interview not found");
  return row;
}

/** A failed lookup that shouldn't stop a save: logged (no addresses in the log), then treated as no answer. */
const logged = (what: string) => (e: unknown) => {
  console.error(`[${what}] lookup failed:`, e instanceof Error ? e.message : e);
  return null;
};

// ---------- Home base and preferences ----------
const airlineCodes = (s: string) => [...new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter((c) => c.length === 2))];

export async function saveHomeBase(fd: FormData) {
  const user = await requireUser();
  const airport = airportByCode(str(fd, "homeAirport"));
  const address = optional(fd, "homeAddress");
  const current = await getProfile(user.id);
  // Geocode a changed address (Google); otherwise keep what we had, or fall back to the airport.
  let lat = current.homeLat;
  let lng = current.homeLng;
  if (address && address !== current.homeAddress) {
    const g = await geocode(address).catch(logged("geocode"));
    lat = g?.lat ?? airport?.lat ?? null;
    lng = g?.lng ?? airport?.lng ?? null;
  } else if (!address) {
    lat = airport?.lat ?? null;
    lng = airport?.lng ?? null;
  }
  const num = (k: string, min: number, max: number, dflt: number) => {
    const n = Number(str(fd, k));
    return Number.isFinite(n) && str(fd, k) !== "" ? Math.min(max, Math.max(min, n)) : dflt;
  };
  const cardIds = new Set(CARDS.map((c) => c.id));
  const type = str(fd, "fellowshipType");
  const values = {
    userId: user.id,
    fellowshipType: isFellowshipType(type) ? type : current.fellowshipType,
    homeAirport: airport?.iata ?? null,
    homeAddress: address,
    homeLat: lat,
    homeLng: lng,
    maxDriveHours: num("maxDriveHours", 0, 12, DEFAULT_PROFILE.maxDriveHours),
    maxStops: num("maxStops", 0, 2, DEFAULT_PROFILE.maxStops),
    cabin: ["economy", "premium_economy", "business"].includes(str(fd, "cabin")) ? str(fd, "cabin") : "economy",
    checkedBags: num("checkedBags", 0, 2, 0),
    maxAnnualFee: num("maxAnnualFee", 0, 2000, DEFAULT_PROFILE.maxAnnualFee),
    loungeVisitValue: num("loungeVisitValue", 0, 200, DEFAULT_PROFILE.loungeVisitValue),
    loungeGuests: num("loungeGuests", 0, 2, 0),
    ownedCards: fd.getAll("ownedCards").map(String).filter((c) => cardIds.has(c)),
    // "offer:<card id>" fields: points they've been shown. Blank means use the typical offer.
    welcomeOffers: Object.fromEntries(
      CARDS.flatMap((c) => {
        const raw = str(fd, `offer:${c.id}`).replace(/[,\s]/g, "");
        const n = Number(raw);
        return raw && Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? [[c.id, Math.round(n)]] : [];
      }),
    ),
    preferredAirlines: airlineCodes(str(fd, "preferredAirlines")),
    avoidedAirlines: airlineCodes(str(fd, "avoidedAirlines")),
    updatedAt: new Date(),
  };
  await db.insert(profiles).values(values).onConflictDoUpdate({ target: profiles.userId, set: values });
  refresh();
}

// ---------- Interviews ----------
const statusSchema = z.enum(["invited", "scheduled", "waitlisted", "completed", "cancelled"]);
const kindSchema = z.enum(["interview", "social", "tour", "second_look", "other"]);

async function createInterviewRow(userId: string, programId: string, event: { date: string; startTime?: string | null; endTime?: string | null; inPerson: boolean }) {
  const [iv] = await db.insert(interviews).values({ userId, programId }).returning({ id: interviews.id });
  await db.insert(interviewEvents).values({ interviewId: iv.id, kind: "interview", date: event.date, startTime: event.startTime ?? "07:00", endTime: event.endTime ?? "16:00", inPerson: event.inPerson });
  return iv.id;
}

export async function createInterview(fd: FormData) {
  const user = await requireUser();
  const programId = str(fd, "programId");
  const date = str(fd, "date");
  if (!programId || !DATE.test(date)) throw new Error("Pick a program and a date");
  if (!(await canUseProgram(user.id, programId))) throw new Error("Unknown program");
  const id = await createInterviewRow(user.id, programId, { date, startTime: time(fd, "startTime"), endTime: time(fd, "endTime"), inPerson: str(fd, "inPerson") !== "false" });
  refresh();
  redirect(`/interviews/${id}`);
}

/** A program that isn't on the list, from a Google Places hospital (or typed by hand). Visible only to its creator. */
async function addProgram(userId: string, p: { name: string; hospital?: string | null; address?: string | null; city: string; state: string; lat: number | null; lng: number | null; website?: string | null; source: "places" | "manual"; key: string }) {
  // Scoped to the person: two people adding the same hospital each get their own private row.
  const owner = createHash("sha256").update(userId).digest("hex").slice(0, 10);
  const id = `${p.source}-${owner}-${p.key}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 120);
  const { fellowshipType } = await getProfile(userId);
  await db
    .insert(programs)
    .values({ id, name: p.name, hospital: p.hospital ?? p.name, address: p.address, city: p.city || "Unknown", state: p.state || "", lat: p.lat, lng: p.lng, website: p.website, source: p.source, specialty: fellowshipType, createdBy: userId })
    .onConflictDoNothing();
  return id;
}

export type ImportResult = { added: number; needsLocation: string[]; skipped: string[] };

export async function updateInterview(id: string, fd: FormData) {
  const user = await requireUser();
  await ownInterview(user.id, id);
  const address = optional(fd, "address");
  const [current] = await db.select().from(interviews).where(eq(interviews.id, id));
  let lat = current.lat;
  let lng = current.lng;
  if (address !== current.address) {
    const g = address ? await geocode(address).catch(logged("geocode")) : null;
    lat = g?.lat ?? null;
    lng = g?.lng ?? null;
  }
  const cont = str(fd, "continueFromPrevious");
  const programId = str(fd, "programId");
  if (programId && !(await canUseProgram(user.id, programId))) throw new Error("Unknown program");
  await db
    .update(interviews)
    .set({
      status: statusSchema.catch("scheduled").parse(str(fd, "status")),
      address,
      lat,
      lng,
      airport: airportByCode(str(fd, "airport"))?.iata ?? null,
      continueFromPrevious: cont === "stay" ? true : cont === "home" ? false : null,
      hotelNightBefore: str(fd, "hotelNightBefore") === "on",
      notes: optional(fd, "notes"),
      ...(programId ? { programId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(interviews.id, id));
  refresh();
}

/** Driving in, but staying nearby the night before (true), or not (false). */
export async function setHotelNightBefore(id: string, value: boolean) {
  const user = await requireUser();
  await ownInterview(user.id, id);
  await db.update(interviews).set({ hotelNightBefore: !!value, updatedAt: new Date() }).where(eq(interviews.id, id));
  refresh();
}

/** Stay on the road from the interview before this one (true), go home (false), or decide automatically (null). */
export async function setContinue(id: string, value: boolean | null) {
  const user = await requireUser();
  await ownInterview(user.id, id);
  await db.update(interviews).set({ continueFromPrevious: value, updatedAt: new Date() }).where(eq(interviews.id, id));
  refresh();
}

export async function deleteInterview(id: string) {
  const user = await requireUser();
  await ownInterview(user.id, id);
  await db.delete(interviews).where(eq(interviews.id, id));
  // Picks for legs and stays at this interview go with it. Booked ones stay, so the plan can show them as
  // "not in your plan" until they're changed with the airline or hotel.
  await db.delete(flightSelections).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.status, "tentative"), sql`${flightSelections.legKey} like ${`%${id}%`}`));
  await db.delete(hotelSelections).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.status, "tentative"), sql`${hotelSelections.stayKey} like ${`${id}@%`}`));
  refresh();
  redirect("/interviews");
}

export async function addEvent(interviewId: string, fd: FormData) {
  const user = await requireUser();
  await ownInterview(user.id, interviewId);
  const date = str(fd, "date");
  if (!DATE.test(date)) throw new Error("Pick a date");
  await db.insert(interviewEvents).values({
    interviewId,
    kind: kindSchema.catch("other").parse(str(fd, "kind")),
    title: optional(fd, "title"),
    date,
    startTime: time(fd, "startTime"),
    endTime: time(fd, "endTime"),
    inPerson: str(fd, "inPerson") !== "false",
    location: optional(fd, "location"),
  });
  refresh();
}

export async function deleteEvent(eventId: string) {
  const user = await requireUser();
  const [ev] = await db.select({ interviewId: interviewEvents.interviewId }).from(interviewEvents).where(eq(interviewEvents.id, eventId));
  if (!ev) return;
  await ownInterview(user.id, ev.interviewId);
  await db.delete(interviewEvents).where(eq(interviewEvents.id, eventId));
  refresh();
}

/** Adds a hospital found on Google Places as this person's own program, and returns its id. */
export async function addPlaceProgram(fd: FormData) {
  const user = await requireUser();
  const lat = Number(str(fd, "lat"));
  const lng = Number(str(fd, "lng"));
  return addProgram(user.id, {
    name: str(fd, "name"),
    hospital: str(fd, "name"),
    address: optional(fd, "address"),
    city: str(fd, "city"),
    state: str(fd, "state"),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    website: optional(fd, "website"),
    source: "places",
    key: str(fd, "placeId") || str(fd, "name"),
  });
}

// ---------- Flights ----------
const segmentSchema = z.object({
  carrier: z.string(),
  carrierName: z.string(),
  flightNumber: z.string(),
  operatingCarrier: z.string().optional(),
  from: z.string(),
  to: z.string(),
  departLocal: z.string(),
  arriveLocal: z.string(),
  durationMin: z.number(),
});
/** Leg keys look like "home>id", "id>id" or "id>home". */
const LEG_KEY = /^[\w-]{1,64}>[\w-]{1,64}$/;

const offerSchema = z.object({
  id: z.string(),
  provider: z.enum(["google", "duffel", "sample"]),
  price: z.number().nonnegative(),
  currency: z.string(),
  airline: z.string(),
  airlineName: z.string(),
  from: z.string(),
  to: z.string(),
  departLocal: z.string(),
  arriveLocal: z.string(),
  durationMin: z.number(),
  stops: z.number(),
  segments: z.array(segmentSchema).min(1),
  cabin: z.string(),
  checkedBagsIncluded: z.number().optional(),
  refundable: z.boolean().optional(),
  changeable: z.boolean().optional(),
});

/**
 * Pick a flight for a leg. With keepBooked (the helper's cards), a flight they've already booked is left alone and
 * false comes back; picking on the leg page replaces it, since they chose to.
 */
export async function pickFlight(legKey: string, offerJson: string, keepBooked = false): Promise<boolean> {
  const user = await requireUser();
  if (!LEG_KEY.test(legKey)) throw new Error("Bad leg");
  const offer = await trustedOffer(offerSchema.parse(JSON.parse(offerJson)) as FlightOffer);
  const saved = await db
    .insert(flightSelections)
    .values({ userId: user.id, legKey, offer, status: "tentative" })
    .onConflictDoUpdate({
      target: [flightSelections.userId, flightSelections.legKey],
      set: { offer, status: "tentative", paidPrice: null, riskAccepted: false, problem: null, updatedAt: new Date() },
      ...(keepBooked ? { setWhere: sql`${flightSelections.status} <> 'booked'` } : {}),
    })
    .returning({ id: flightSelections.legKey });
  refresh();
  return saved.length > 0;
}

/** Program names of this person's interviews, by interview id: the helper's cards show these, not what the model wrote. */
export async function interviewNames(): Promise<Record<string, string>> {
  const user = await requireUser();
  const rows = await db
    .select({ id: interviews.id, name: programs.name })
    .from(interviews)
    .innerJoin(programs, eq(programs.id, interviews.programId))
    .where(eq(interviews.userId, user.id));
  return Object.fromEntries(rows.map((r) => [r.id, r.name.split(" / ")[0].replace(/ \(.*\)$/, "")]));
}

/** Take a flight that lands too late or leaves mid-interview anyway (true), or flag it again (false). */
export async function setFlightRiskAccepted(legKey: string, accepted: boolean) {
  const user = await requireUser();
  await db
    .update(flightSelections)
    .set({ riskAccepted: !!accepted, updatedAt: new Date() })
    .where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, legKey)));
  refresh();
}

export async function setFlightStatus(legKey: string, raw: "tentative" | "booked") {
  const user = await requireUser();
  const status = pickStatus.parse(raw);
  await db.update(flightSelections).set({ status, updatedAt: new Date() }).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, legKey)));
  refresh();
}

/**
 * Move a flight pick saved under a leg the plan no longer has onto a current leg. If that leg already has the same
 * flight (it was entered twice), the old copy just goes.
 */
export async function moveFlightPick(fromKey: string, toKey: string) {
  const user = await requireUser();
  if (!LEG_KEY.test(fromKey) || !LEG_KEY.test(toKey)) throw new Error("Bad leg");
  const s = await getSeasonPlan(user.id);
  const stray = s.picks.get(fromKey);
  if (!stray || s.legs.some((l) => l.key === fromKey)) throw new Error("That pick is already on your plan. Reload the page.");
  // Only where it belongs: never over a different flight on that leg.
  const place = placeStrayFlight(stray.offer, s.legs, s.picks);
  if (!place || place.leg.key !== toKey) throw new Error("That flight doesn't match the leg. Reload the page.");
  const mine = and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, fromKey));
  if (place.kind === "duplicate") {
    // Keep what they recorded on the old copy (booked, what they paid) if the one on the plan doesn't have it.
    const kept = s.picks.get(toKey)!;
    if ((stray.status === "booked" && kept.status !== "booked") || (stray.paidPrice != null && kept.paidPrice == null))
      await db
        .update(flightSelections)
        .set({
          status: stray.status === "booked" ? "booked" : kept.status,
          paidPrice: kept.paidPrice ?? stray.paidPrice,
          riskAccepted: kept.riskAccepted || stray.riskAccepted,
          updatedAt: new Date(),
        })
        .where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, toKey)));
    await db.delete(flightSelections).where(mine);
  }
  else await db.update(flightSelections).set({ legKey: toKey, updatedAt: new Date() }).where(mine);
  refresh();
}

export async function clearFlight(legKey: string) {
  const user = await requireUser();
  await db.delete(flightSelections).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, legKey)));
  refresh();
}

export async function clearAllInterviews() {
  const user = await requireUser();
  const mine = await db.select({ id: interviews.id }).from(interviews).where(eq(interviews.userId, user.id));
  if (mine.length) await db.delete(interviews).where(inArray(interviews.id, mine.map((m) => m.id)));
  await db.delete(flightSelections).where(eq(flightSelections.userId, user.id));
  await db.delete(hotelSelections).where(eq(hotelSelections.userId, user.id));
  refresh();
}

// ---------- Invites ----------
const emailSchema = z.string().trim().toLowerCase().email().max(254);

async function requireAdmin() {
  const user = await requireUser();
  if (!isAdmin(user.email)) throw new Error("Only an admin can manage invites");
  return user;
}

/** Admin only: invite someone so they can get a sign-in link. Emails them a button to the sign-in page. */
export async function inviteSomeone(fd: FormData) {
  const user = await requireAdmin();
  const email = emailSchema.parse(str(fd, "email"));
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, email));
  if (existing) return { status: "has-account" as const };
  await db.insert(invites).values({ email, invitedBy: user.id }).onConflictDoNothing();
  const base = process.env.AUTH_URL || "http://localhost:3000";
  const url = `${base}/login?email=${encodeURIComponent(email)}`;
  const from = user.name || user.email;
  await sendEmail({
    to: email,
    subject: `${from} invited you to Interview Planner`,
    html: bigButtonEmail("You're invited to Interview Planner", [`${from} invited you to plan your interview travel: trips, flights and drives from your interview list.`], url, "Sign in"),
    text: `${from} invited you to Interview Planner. Sign in: ${url}`,
  });
  revalidatePath("/settings");
  return { status: "invited" as const };
}

/** Admin only: withdraw an invite. People who already signed in keep their account. */
export async function withdrawInvite(email: string) {
  await requireAdmin();
  const address = emailSchema.parse(email);
  await db.delete(invites).where(eq(invites.email, address));
  // A sign-in link already emailed would otherwise still work for a day and create the account.
  await db.delete(verificationTokens).where(eq(sql`lower(${verificationTokens.identifier})`, address));
  revalidatePath("/settings");
}

/**
 * Admin only: remove someone who has signed up. Deletes their account, which signs them out everywhere and deletes
 * their interviews, picks, settings and helper conversations; they can't sign in again unless re-invited.
 * Admins (ADMIN_EMAILS) can't be removed here, including yourself.
 */
export async function removeMember(email: string) {
  await requireAdmin();
  const address = emailSchema.parse(email);
  if (isAdmin(address)) throw new Error("Admins are set in ADMIN_EMAILS and can't be removed here");
  await db.delete(users).where(eq(sql`lower(${users.email})`, address));
  await db.delete(invites).where(eq(invites.email, address));
  await db.delete(verificationTokens).where(eq(sql`lower(${verificationTokens.identifier})`, address));
  revalidatePath("/settings");
}

// ---------- Changes the Claude helper proposes (applied only when the person taps Apply on its card) ----------
const placeSchema = z.object({
  name: z.string().min(1).max(200),
  address: z.string().max(400).optional(),
  city: z.string().max(100).default(""),
  state: z.string().max(40).default(""),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  placeId: z.string().max(300).optional(),
  website: z.string().max(500).optional(),
});
const eventInput = z.object({
  kind: kindSchema.default("interview"),
  title: z.string().max(200).optional(),
  date: z.string().regex(DATE),
  startTime: z.string().regex(TIME).optional(),
  endTime: z.string().regex(TIME).optional(),
  inPerson: z.boolean().default(true),
  location: z.string().max(400).optional(),
});
const pickStatus = z.enum(["tentative", "booked"]);
export type AgentEvent = z.input<typeof eventInput>;

/** Adds interviews: each with a program from the list (programId) or a hospital found on Google (place). */
export async function agentAddInterviews(items: { programId?: string; place?: z.input<typeof placeSchema>; status?: string; events: AgentEvent[] }[]) {
  const user = await requireUser();
  if (!Array.isArray(items) || items.length > 30) throw new Error("Add up to 30 interviews at a time");
  const ids: string[] = [];
  for (const raw of items) {
    const events = z.array(eventInput).min(1).max(20).parse(raw.events);
    let programId = raw.programId;
    if (programId) {
      if (!(await canUseProgram(user.id, programId))) throw new Error(`Unknown program ${programId}`);
    } else if (raw.place) {
      const pl = placeSchema.parse(raw.place);
      programId = await addProgram(user.id, { ...pl, hospital: pl.name, lat: pl.lat ?? null, lng: pl.lng ?? null, source: pl.placeId ? "places" : "manual", key: pl.placeId ?? pl.name });
    } else throw new Error("Each interview needs a program or a place");
    const [iv] = await db
      .insert(interviews)
      .values({ userId: user.id, programId, status: statusSchema.catch("scheduled").parse(raw.status ?? "scheduled") })
      .returning({ id: interviews.id });
    await db.insert(interviewEvents).values(events.map((e) => ({ ...e, interviewId: iv.id, startTime: e.startTime ?? null, endTime: e.endTime ?? null })));
    ids.push(iv.id);
  }
  refresh();
  return ids;
}

export async function agentAddEvents(interviewId: string, events: AgentEvent[]) {
  const user = await requireUser();
  await ownInterview(user.id, interviewId);
  const rows = z.array(eventInput).min(1).max(20).parse(events);
  await db.insert(interviewEvents).values(rows.map((e) => ({ ...e, interviewId, startTime: e.startTime ?? null, endTime: e.endTime ?? null })));
  refresh();
}

/** Changes the given fields only. An empty string clears address, airport or notes. */
export async function agentUpdateInterview(
  id: string,
  patch: { status?: string; address?: string; airport?: string; notes?: string; continueFromPrevious?: "auto" | "stay" | "home" },
) {
  const user = await requireUser();
  await ownInterview(user.id, id);
  patch = z
    .object({
      status: z.string().max(20).optional(),
      address: z.string().max(400).optional(),
      airport: z.string().max(10).optional(),
      notes: z.string().max(MAX_TEXT).optional(),
      continueFromPrevious: z.enum(["auto", "stay", "home"]).optional(),
    })
    .parse(patch);
  const set: Partial<typeof interviews.$inferInsert> = { updatedAt: new Date() };
  if (patch.status) set.status = statusSchema.parse(patch.status);
  if (patch.notes !== undefined) set.notes = patch.notes || null;
  if (patch.airport !== undefined) set.airport = airportByCode(patch.airport)?.iata ?? null;
  if (patch.continueFromPrevious) set.continueFromPrevious = patch.continueFromPrevious === "auto" ? null : patch.continueFromPrevious === "stay";
  if (patch.address !== undefined) {
    const g = patch.address ? await geocode(patch.address).catch(logged("geocode")) : null;
    set.address = patch.address || null;
    set.lat = g?.lat ?? null;
    set.lng = g?.lng ?? null;
  }
  await db.update(interviews).set(set).where(eq(interviews.id, id));
  refresh();
}

/**
 * The helper's flight suggestions as the search actually returned them: the cards show these, never the numbers the
 * model wrote. null for one that didn't come from a search; booked when that leg already has a booked flight.
 */
export async function checkFlightOffers(items: { legKey?: string; offer: unknown }[]): Promise<({ offer: FlightOffer; booked: boolean } | null)[]> {
  const user = await requireUser();
  const booked = new Set(
    (await db.select({ legKey: flightSelections.legKey }).from(flightSelections).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.status, "booked")))).map((r) => r.legKey),
  );
  return Promise.all(
    items.slice(0, 12).map(async (it) => {
      const parsed = offerSchema.safeParse(it.offer);
      if (!parsed.success) return null;
      try {
        return { offer: await trustedOffer(parsed.data as FlightOffer), booked: !!it.legKey && booked.has(it.legKey) };
      } catch {
        return null;
      }
    }),
  );
}

/** A trip suggestion: stay-or-go-home choices for gaps, then flight picks for legs. */
export async function agentApplyTripPlan(plan: { gaps?: { interviewId: string; stay: boolean | null }[]; flights?: { legKey: string; offer: unknown }[] }) {
  const user = await requireUser();
  for (const g of plan.gaps ?? []) {
    await ownInterview(user.id, g.interviewId);
    await db.update(interviews).set({ continueFromPrevious: g.stay, updatedAt: new Date() }).where(eq(interviews.id, g.interviewId));
  }
  const kept: string[] = [];
  for (const f of plan.flights ?? []) {
    if (!LEG_KEY.test(f.legKey)) throw new Error("Bad leg");
    const offer = await trustedOffer(offerSchema.parse(f.offer) as FlightOffer);
    const saved = await db
      .insert(flightSelections)
      .values({ userId: user.id, legKey: f.legKey, offer, status: "tentative" })
      // A flight they've already booked stays: the helper's plan only fills in or replaces tentative picks.
      .onConflictDoUpdate({
        target: [flightSelections.userId, flightSelections.legKey],
        set: { offer, status: "tentative", paidPrice: null, riskAccepted: false, problem: null, updatedAt: new Date() },
        setWhere: sql`${flightSelections.status} <> 'booked'`,
      })
      .returning({ legKey: flightSelections.legKey });
    if (!saved.length) kept.push(f.legKey);
  }
  refresh();
  return kept.length ? { keptBookedLegs: kept, note: "These legs already had a booked flight, so they were left as they were." } : undefined;
}

export async function agentSetHomeBase(input: { address?: string; airport?: string; maxDriveHours?: number }) {
  const user = await requireUser();
  const current = await getProfile(user.id);
  const fd = new FormData();
  fd.set("fellowshipType", current.fellowshipType);
  fd.set("homeAddress", input.address ?? current.homeAddress ?? "");
  fd.set("homeAirport", input.airport ?? current.homeAirport ?? "");
  fd.set("maxDriveHours", String(input.maxDriveHours ?? current.maxDriveHours));
  fd.set("maxStops", String(current.maxStops));
  fd.set("cabin", current.cabin);
  fd.set("checkedBags", String(current.checkedBags));
  fd.set("maxAnnualFee", String(current.maxAnnualFee));
  fd.set("loungeVisitValue", String(current.loungeVisitValue));
  fd.set("preferredAirlines", current.preferredAirlines.join(","));
  fd.set("avoidedAirlines", current.avoidedAirlines.join(","));
  fd.set("loungeGuests", String(current.loungeGuests));
  for (const [id, pts] of Object.entries(current.welcomeOffers)) fd.set(`offer:${id}`, String(pts));
  for (const c of current.ownedCards) fd.append("ownedCards", c);
  await saveHomeBase(fd);
}

const MAX_IMPORT_ROWS = 60;

// ---------- Flexible import: read a pasted schedule, preview it, then save what the person confirms ----------
export type PreviewRow = { item: AgendaItem; programId: string | null; match: "matched" | "choose" | "none"; candidates: string[] };

/** Reads a pasted schedule with Claude when available, else the rule-based table parser, and matches programs. */
export async function previewAgenda(text: string): Promise<{ rows: PreviewRow[]; readBy: "claude" | "rules" }> {
  const user = await requireUser();
  const all = await visiblePrograms(user.id);
  const isProgram = (s: string) => matchProgram(s, all).kind === "matched";
  const withinAllowance = text.trim() ? await spend(user.id, "claude_agenda").then(() => true, () => false) : false;
  const fromClaude = withinAllowance ? await extractAgendaWithClaude(text) : null;
  const items = fromClaude ?? parseAgendaTable(text, isProgram);
  const rows = items
    .filter((it) => it.date && DATE.test(it.date))
    .map((item) => {
      const m = matchProgram(item.programText || item.address || "", all);
      return {
        item,
        programId: m.kind === "matched" ? m.programId : m.kind === "choose" ? m.candidates[0] : null,
        match: m.kind,
        candidates: m.kind === "choose" ? m.candidates : m.kind === "matched" ? m.alternatives : [],
      };
    });
  return { rows, readBy: fromClaude ? "claude" : "rules" };
}

/**
 * Saves confirmed preview rows. A row without a program is looked up as a hospital on Google Places (by its name and
 * address), else added by name for the person to place later. The interview day keeps blank times when they were TBD.
 */
export async function importAgendaRows(rows: { item: AgendaItem; programId: string | null }[], format: "in_person" | "virtual" = "in_person"): Promise<ImportResult> {
  const user = await requireUser();
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import up to ${MAX_IMPORT_ROWS} interviews at a time`);
  const result: ImportResult = { added: 0, needsLocation: [], skipped: [] };
  const inPerson = format !== "virtual";
  for (const { item, programId: chosen } of rows) {
    if (!item.date || !DATE.test(item.date)) {
      result.skipped.push(item.programText);
      continue;
    }
    let programId = chosen;
    if (programId && !(await canUseProgram(user.id, programId))) programId = null;
    const name = item.programText || item.address || "Interview";
    if (!programId) {
      const hit = (await searchHospitals([name, item.address].filter(Boolean).join(" ")).catch((e) => (logged("places")(e), [])))[0];
      programId = hit
        ? await addProgram(user.id, { name, hospital: hit.name, address: hit.address, city: hit.city, state: hit.state, lat: hit.lat, lng: hit.lng, website: hit.website, source: "places", key: hit.placeId })
        : await addProgram(user.id, { name, city: "", state: "", lat: null, lng: null, source: "manual", key: name });
      if (!hit && !item.address) result.needsLocation.push(name);
    }
    // Where to show up: geocoded from the address when it's a real place (Google), else the program's hospital.
    const g = item.address ? await geocode(item.address).catch(logged("geocode")) : null;
    const notes = [...item.notes, item.timeZone ? `Times are ${item.timeZone}` : ""].filter(Boolean).join("\n");
    const [iv] = await db
      .insert(interviews)
      .values({ userId: user.id, programId, address: item.address, lat: g?.lat ?? null, lng: g?.lng ?? null, notes: notes || null })
      .returning({ id: interviews.id });
    const time = (t: string | null) => (t && TIME.test(t) ? t : null);
    await db.insert(interviewEvents).values([
      { interviewId: iv.id, kind: "interview" as const, date: item.date, startTime: time(item.startTime), endTime: time(item.endTime), inPerson },
      ...item.events
        .filter((e) => DATE.test(e.date))
        .map((e) => ({ interviewId: iv.id, kind: e.kind, title: e.title, date: e.date, startTime: time(e.startTime), endTime: time(e.endTime), inPerson: e.inPerson })),
    ]);
    result.added++;
  }
  refresh();
  return result;
}

// ---------- Hotels ----------
const hotelSchema = z.object({
  id: z.string(),
  provider: z.enum(["google", "sample"]),
  name: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  miles: z.number().nullable(),
  nightly: z.number().nullable(),
  total: z.number().nullable(),
  stars: z.number().nullable(),
  rating: z.number().nullable(),
  reviews: z.number().nullable(),
  link: z.string().nullable(),
  image: z.string().nullable(),
  amenities: z.array(z.string()),
});

export async function pickHotel(stay: { key: string; checkIn: string; checkOut: string }, hotel: HotelOption) {
  const user = await requireUser();
  // Only a stay the plan has, with its own dates; and only a hotel the search returned.
  const s = await getSeasonPlan(user.id);
  const planned = s.stays.find((x) => x.key === stay.key);
  if (!planned || planned.checkIn !== stay.checkIn || planned.checkOut !== stay.checkOut) throw new Error("That stay isn't in your plan anymore. Reload the page.");
  const h = await trustedHotel(hotelSchema.parse(hotel) as HotelOption, { checkIn: planned.checkIn, checkOut: planned.checkOut, near: planned.location });
  await db
    .insert(hotelSelections)
    .values({ userId: user.id, stayKey: stay.key, checkIn: stay.checkIn, checkOut: stay.checkOut, hotel: h })
    .onConflictDoUpdate({ target: [hotelSelections.userId, hotelSelections.stayKey], set: { hotel: h, checkIn: stay.checkIn, checkOut: stay.checkOut, status: "tentative", paidPrice: null, problem: null, updatedAt: new Date() } });
  refresh();
}

/** The helper's hotel suggestion as the search returned it, for its card; null if it isn't from a search for that stay. */
export async function checkHotelOffer(stay: { key: string }, hotel: unknown): Promise<HotelOption | null> {
  const user = await requireUser();
  const planned = (await getSeasonPlan(user.id)).stays.find((x) => x.key === stay.key);
  const parsed = hotelSchema.safeParse(hotel);
  if (!planned || !parsed.success) return null;
  return trustedHotel(parsed.data as HotelOption, { checkIn: planned.checkIn, checkOut: planned.checkOut, near: planned.location }).catch(() => null);
}

export async function setHotelStatus(stayKey: string, raw: "tentative" | "booked") {
  const user = await requireUser();
  const status = pickStatus.parse(raw);
  await db.update(hotelSelections).set({ status, updatedAt: new Date() }).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, stayKey)));
  refresh();
}

/** No hotel needed for this stay: staying with family or friends. Saved as the stay's pick, at $0. */
export async function stayWithoutHotel(stay: { key: string; checkIn: string; checkOut: string }, rawName?: string) {
  const user = await requireUser();
  const planned = (await getSeasonPlan(user.id)).stays.find((x) => x.key === stay.key);
  if (!planned) throw new Error("That stay isn't in your plan anymore. Reload the page.");
  const name = z.string().trim().max(80).optional().parse(rawName) || "Staying with family or friends";
  const hotel: HotelOption = { id: "own", provider: "own", name, lat: null, lng: null, miles: null, nightly: 0, total: 0, stars: null, rating: null, reviews: null, link: null, image: null, amenities: [] };
  const row = { hotel, checkIn: planned.checkIn, checkOut: planned.checkOut, status: "booked", paidPrice: 0, problem: null };
  await db
    .insert(hotelSelections)
    .values({ userId: user.id, stayKey: planned.key, ...row })
    .onConflictDoUpdate({ target: [hotelSelections.userId, hotelSelections.stayKey], set: { ...row, updatedAt: new Date() } });
  refresh();
}

/** Flag something wrong with a booking (a failed payment, a reservation to confirm) until it's sorted; null clears it. */
export async function setBookingProblem(kind: "flight" | "hotel", key: string, raw: string | null) {
  const user = await requireUser();
  const problem = z.string().trim().max(300).nullable().parse(raw) || null;
  if (kind === "flight") {
    if (!LEG_KEY.test(key)) throw new Error("Bad leg");
    await db.update(flightSelections).set({ problem, updatedAt: new Date() }).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, key)));
  } else {
    await db.update(hotelSelections).set({ problem, updatedAt: new Date() }).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, key)));
  }
  refresh();
}

export async function clearHotel(stayKey: string) {
  const user = await requireUser();
  await db.delete(hotelSelections).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, stayKey)));
  refresh();
}

// ---------- What they actually paid ----------
const paidSchema = z.coerce.number().int().min(0).max(100_000).nullable();

/** Saves what a booked flight actually cost (null clears it) and marks it booked. */
export async function setFlightPaid(legKey: string, raw: number | null) {
  const user = await requireUser();
  if (!LEG_KEY.test(legKey)) throw new Error("Bad leg");
  const paidPrice = paidSchema.parse(raw);
  await db
    .update(flightSelections)
    .set({ paidPrice, ...(paidPrice != null ? { status: "booked" } : {}), updatedAt: new Date() })
    .where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, legKey)));
  refresh();
}

/** Saves what a booked hotel stay actually cost in total (null clears it) and marks it booked. */
export async function setHotelPaid(stayKey: string, raw: number | null) {
  const user = await requireUser();
  const paidPrice = paidSchema.parse(raw);
  await db
    .update(hotelSelections)
    .set({ paidPrice, ...(paidPrice != null ? { status: "booked" } : {}), updatedAt: new Date() })
    .where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, stayKey)));
  refresh();
}

const IATA = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Airport code, like LAX");
const bookedFlightSchema = z.object({
  airline: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2}$/, "Two-letter airline code, like DL"),
  flightNumbers: z.string().trim().max(60),
  via: z.string().trim().toUpperCase().max(30).optional(),
  from: IATA,
  to: IATA,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  depart: z.string().regex(/^\d{2}:\d{2}$/),
  arrive: z.string().regex(/^\d{2}:\d{2}$/),
  price: z.coerce.number().int().min(0).max(100_000),
});

/** A flight they booked that the search didn't show (or booked elsewhere): saved as this leg's booked pick. */
export async function addBookedFlight(legKey: string, fd: FormData) {
  const user = await requireUser();
  if (!LEG_KEY.test(legKey)) throw new Error("Bad leg");
  const f = bookedFlightSchema.parse(Object.fromEntries(fd));
  // An arrival clock time earlier than departure means it lands the next day (red-eye).
  const arriveDate = f.arrive < f.depart ? new Date(Date.parse(`${f.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : f.date;
  const departLocal = `${f.date}T${f.depart}`;
  const arriveLocal = `${arriveDate}T${f.arrive}`;
  const numbers = f.flightNumbers.split(/[\s,+/]+/).filter(Boolean).map((n) => (/^\d+$/.test(n) ? `${f.airline}${n}` : n.toUpperCase()));
  const airlineName = AIRLINE_NAME[f.airline] ?? f.airline;
  const via = (f.via ?? "").split(/[\s,]+/).filter((c) => /^[A-Z]{3}$/.test(c)).slice(0, 3);
  const legs = Math.max(numbers.length, via.length + 1, 1);
  const offer: FlightOffer = {
    id: `manual-${crypto.randomUUID()}`,
    provider: "manual",
    price: f.price,
    currency: "USD",
    airline: f.airline,
    airlineName,
    from: f.from,
    to: f.to,
    departLocal,
    arriveLocal,
    durationMin: 0, // unknown: the two clocks can be in different time zones
    stops: Math.max(0, numbers.length - 1, via.length),
    segments: Array.from({ length: legs }, (_, i) => ({
      carrier: f.airline,
      carrierName: airlineName,
      flightNumber: numbers[i] ?? "",
      // Airports along the way: from, each connection, to.
      from: i === 0 ? f.from : (via[i - 1] ?? ""),
      to: i === legs - 1 ? f.to : (via[i] ?? ""),
      departLocal: i === 0 ? departLocal : "",
      arriveLocal: i === legs - 1 ? arriveLocal : "",
      durationMin: 0,
    })),
    cabin: "economy",
  };
  await db
    .insert(flightSelections)
    .values({ userId: user.id, legKey, offer, status: "booked", paidPrice: f.price })
    .onConflictDoUpdate({ target: [flightSelections.userId, flightSelections.legKey], set: { offer, status: "booked", paidPrice: f.price, riskAccepted: false, problem: null, updatedAt: new Date() } });
  refresh();
}


// ---------- Rental cars ----------

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const rentalForm = z
  .object({
    interviewId: z.string().min(1),
    company: z.string().min(1, "Which company?").max(80),
    pickup: z.string().min(2, "Where do you pick it up?").max(120),
    pickupDate: z.string().regex(DAY, "Pickup date"),
    dropoff: z.string().min(2, "Where do you return it?").max(120),
    dropoffDate: z.string().regex(DAY, "Return date"),
    price: z.coerce.number().int().min(0).max(20_000).nullable(),
    status: z.enum(["tentative", "booked"]),
    confirmation: z.string().max(80).nullable(),
  })
  .refine((r) => r.dropoffDate >= r.pickupDate, { message: "Return can't be before pickup." });

/** Save the rental car for a trip (one per trip, keyed by an interview on it). */
export async function saveRental(_: unknown, fd: FormData): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const price = str(fd, "price").replace(/[$,]/g, "");
  const parsed = rentalForm.safeParse({
    interviewId: str(fd, "interviewId"),
    company: str(fd, "company"),
    pickup: str(fd, "pickup"),
    pickupDate: str(fd, "pickupDate"),
    dropoff: str(fd, "dropoff") || str(fd, "pickup"),
    dropoffDate: str(fd, "dropoffDate"),
    price: price ? price : null,
    status: str(fd, "status") === "booked" ? "booked" : "tentative",
    confirmation: optional(fd, "confirmation"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
  const r = parsed.data;
  await ownInterview(user.id, r.interviewId);
  const values = { ...r, price: r.price, updatedAt: new Date() };
  await db
    .insert(rentalCars)
    .values({ userId: user.id, ...values })
    .onConflictDoUpdate({ target: [rentalCars.userId, rentalCars.interviewId], set: values });
  refresh();
  return { ok: true };
}

export async function removeRental(interviewId: string) {
  const user = await requireUser();
  await db.delete(rentalCars).where(and(eq(rentalCars.userId, user.id), eq(rentalCars.interviewId, interviewId)));
  refresh();
}
