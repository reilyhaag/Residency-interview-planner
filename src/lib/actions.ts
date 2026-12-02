"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/auth";
import { db } from "@/db";
import { flightSelections, hotelSelections, interviewEvents, interviews, invites, profiles, programs, users } from "@/db/schema";
import type { HotelOption } from "@/lib/hotel-types";
import { bigButtonEmail, sendEmail } from "@/lib/email";
import { isAdmin } from "@/lib/signup";
import { isFellowshipType } from "@/lib/fellowships";
import { matchProgram } from "@/lib/agenda";
import { parseAgendaTable, type AgendaItem } from "@/lib/agenda-table";
import { extractAgendaWithClaude } from "@/lib/agenda-ai";
import { airportByCode } from "@/lib/geo";
import { geocode, searchHospitals } from "@/lib/google/maps";
import { DEFAULT_PROFILE, getProfile, visiblePrograms } from "@/lib/data";
import type { FlightOffer } from "@/lib/flights/types";
import { CARDS } from "@/lib/cards/catalog";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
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
    const g = await geocode(address).catch(() => null);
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
  const [p] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId));
  if (!p) throw new Error("Unknown program");
  const id = await createInterviewRow(user.id, programId, { date, startTime: time(fd, "startTime"), endTime: time(fd, "endTime"), inPerson: str(fd, "inPerson") !== "false" });
  refresh();
  redirect(`/interviews/${id}`);
}

/** A program that isn't on the list, from a Google Places hospital (or typed by hand). Visible only to its creator. */
async function addProgram(userId: string, p: { name: string; hospital?: string | null; address?: string | null; city: string; state: string; lat: number | null; lng: number | null; website?: string | null; source: "places" | "manual"; key: string }) {
  const id = `${p.source}-${p.key}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 80);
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
    const g = address ? await geocode(address).catch(() => null) : null;
    lat = g?.lat ?? null;
    lng = g?.lng ?? null;
  }
  const cont = str(fd, "continueFromPrevious");
  const programId = str(fd, "programId");
  await db
    .update(interviews)
    .set({
      status: statusSchema.catch("scheduled").parse(str(fd, "status")),
      address,
      lat,
      lng,
      airport: airportByCode(str(fd, "airport"))?.iata ?? null,
      continueFromPrevious: cont === "stay" ? true : cont === "home" ? false : null,
      notes: optional(fd, "notes"),
      ...(programId ? { programId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(interviews.id, id));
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

export async function pickFlight(legKey: string, offerJson: string) {
  const user = await requireUser();
  const offer = offerSchema.parse(JSON.parse(offerJson)) as FlightOffer;
  await db
    .insert(flightSelections)
    .values({ userId: user.id, legKey, offer, status: "tentative" })
    .onConflictDoUpdate({ target: [flightSelections.userId, flightSelections.legKey], set: { offer, status: "tentative", updatedAt: new Date() } });
  refresh();
}

export async function setFlightStatus(legKey: string, status: "tentative" | "booked") {
  const user = await requireUser();
  await db.update(flightSelections).set({ status, updatedAt: new Date() }).where(and(eq(flightSelections.userId, user.id), eq(flightSelections.legKey, legKey)));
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
  await db.delete(invites).where(eq(invites.email, emailSchema.parse(email)));
  revalidatePath("/settings");
}

// ---------- Changes the Claude helper proposes (applied only when the person taps Apply on its card) ----------
const placeSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
  city: z.string().default(""),
  state: z.string().default(""),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  placeId: z.string().optional(),
  website: z.string().optional(),
});
const eventInput = z.object({
  kind: kindSchema.default("interview"),
  title: z.string().optional(),
  date: z.string().regex(DATE),
  startTime: z.string().regex(TIME).optional(),
  endTime: z.string().regex(TIME).optional(),
  inPerson: z.boolean().default(true),
  location: z.string().optional(),
});
export type AgentEvent = z.input<typeof eventInput>;

/** Adds interviews: each with a program from the list (programId) or a hospital found on Google (place). */
export async function agentAddInterviews(items: { programId?: string; place?: z.input<typeof placeSchema>; status?: string; events: AgentEvent[] }[]) {
  const user = await requireUser();
  const ids: string[] = [];
  for (const raw of items) {
    const events = z.array(eventInput).min(1).parse(raw.events);
    let programId = raw.programId;
    if (programId) {
      const [p] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId));
      if (!p) throw new Error(`Unknown program ${programId}`);
    } else if (raw.place) {
      const pl = placeSchema.parse(raw.place);
      programId = await addProgram(user.id, { ...pl, hospital: pl.name, lat: pl.lat ?? null, lng: pl.lng ?? null, source: pl.placeId ? "places" : "manual", key: pl.placeId ?? `${user.id.slice(0, 8)}-${pl.name}` });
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
  const rows = z.array(eventInput).min(1).parse(events);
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
  const set: Partial<typeof interviews.$inferInsert> = { updatedAt: new Date() };
  if (patch.status) set.status = statusSchema.parse(patch.status);
  if (patch.notes !== undefined) set.notes = patch.notes || null;
  if (patch.airport !== undefined) set.airport = airportByCode(patch.airport)?.iata ?? null;
  if (patch.continueFromPrevious) set.continueFromPrevious = patch.continueFromPrevious === "auto" ? null : patch.continueFromPrevious === "stay";
  if (patch.address !== undefined) {
    const g = patch.address ? await geocode(patch.address).catch(() => null) : null;
    set.address = patch.address || null;
    set.lat = g?.lat ?? null;
    set.lng = g?.lng ?? null;
  }
  await db.update(interviews).set(set).where(eq(interviews.id, id));
  refresh();
}

/** A trip suggestion: stay-or-go-home choices for gaps, then flight picks for legs. */
export async function agentApplyTripPlan(plan: { gaps?: { interviewId: string; stay: boolean | null }[]; flights?: { legKey: string; offer: unknown }[] }) {
  const user = await requireUser();
  for (const g of plan.gaps ?? []) {
    await ownInterview(user.id, g.interviewId);
    await db.update(interviews).set({ continueFromPrevious: g.stay, updatedAt: new Date() }).where(eq(interviews.id, g.interviewId));
  }
  for (const f of plan.flights ?? []) {
    const offer = offerSchema.parse(f.offer) as FlightOffer;
    await db
      .insert(flightSelections)
      .values({ userId: user.id, legKey: f.legKey, offer, status: "tentative" })
      .onConflictDoUpdate({ target: [flightSelections.userId, flightSelections.legKey], set: { offer, status: "tentative", updatedAt: new Date() } });
  }
  refresh();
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
  for (const c of current.ownedCards) fd.append("ownedCards", c);
  await saveHomeBase(fd);
}

// ---------- Flexible import: read a pasted schedule, preview it, then save what the person confirms ----------
export type PreviewRow = { item: AgendaItem; programId: string | null; match: "matched" | "choose" | "none"; candidates: string[] };

/** Reads a pasted schedule with Claude when available, else the rule-based table parser, and matches programs. */
export async function previewAgenda(text: string): Promise<{ rows: PreviewRow[]; readBy: "claude" | "rules" }> {
  const user = await requireUser();
  const all = await visiblePrograms(user.id);
  const isProgram = (s: string) => matchProgram(s, all).kind === "matched";
  const fromClaude = text.trim() ? await extractAgendaWithClaude(text) : null;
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
  const result: ImportResult = { added: 0, needsLocation: [], skipped: [] };
  const inPerson = format !== "virtual";
  for (const { item, programId: chosen } of rows) {
    if (!item.date || !DATE.test(item.date)) {
      result.skipped.push(item.programText);
      continue;
    }
    let programId = chosen;
    if (programId) {
      const [p] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId));
      if (!p) programId = null;
    }
    const name = item.programText || item.address || "Interview";
    if (!programId) {
      const hit = (await searchHospitals([name, item.address].filter(Boolean).join(" ")).catch(() => []))[0];
      programId = hit
        ? await addProgram(user.id, { name, hospital: hit.name, address: hit.address, city: hit.city, state: hit.state, lat: hit.lat, lng: hit.lng, website: hit.website, source: "places", key: hit.placeId })
        : await addProgram(user.id, { name, city: "", state: "", lat: null, lng: null, source: "manual", key: `${user.id.slice(0, 8)}-${name}` });
      if (!hit && !item.address) result.needsLocation.push(name);
    }
    // Where to show up: geocoded from the address when it's a real place (Google), else the program's hospital.
    const g = item.address ? await geocode(item.address).catch(() => null) : null;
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
  if (!DATE.test(stay.checkIn) || !DATE.test(stay.checkOut)) throw new Error("Bad dates");
  const h = hotelSchema.parse(hotel) as HotelOption;
  await db
    .insert(hotelSelections)
    .values({ userId: user.id, stayKey: stay.key, checkIn: stay.checkIn, checkOut: stay.checkOut, hotel: h })
    .onConflictDoUpdate({ target: [hotelSelections.userId, hotelSelections.stayKey], set: { hotel: h, checkIn: stay.checkIn, checkOut: stay.checkOut, status: "tentative", updatedAt: new Date() } });
  refresh();
}

export async function setHotelStatus(stayKey: string, status: "tentative" | "booked") {
  const user = await requireUser();
  await db.update(hotelSelections).set({ status, updatedAt: new Date() }).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, stayKey)));
  refresh();
}

export async function clearHotel(stayKey: string) {
  const user = await requireUser();
  await db.delete(hotelSelections).where(and(eq(hotelSelections.userId, user.id), eq(hotelSelections.stayKey, stayKey)));
  refresh();
}
