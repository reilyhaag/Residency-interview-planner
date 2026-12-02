import {

  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { FlightOffer } from "@/lib/flights/types";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

// ---------- Auth.js (same tables as doctor-tracker) ----------
export const users = pgTable("user", {
  id: id(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

const userId = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// ---------- Applicant profile: where they fly from and how they like to travel ----------
export const profiles = pgTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  homeAirport: text("home_airport"), // IATA, e.g. "ORD"
  homeAddress: text("home_address"),
  homeLat: doublePrecision("home_lat"),
  homeLng: doublePrecision("home_lng"),
  cabin: text("cabin").notNull().default("economy"),
  maxStops: integer("max_stops").notNull().default(1),
  /** Interviews this many days apart (or fewer) are chained into one trip instead of flying home in between. */
  chainGapDays: integer("chain_gap_days").notNull().default(2),
  checkedBags: integer("checked_bags").notNull().default(0),
  /** Highest annual fee they'd consider for a new card, in dollars. */
  maxAnnualFee: integer("max_annual_fee").notNull().default(700),
  /** What a lounge visit is worth to them, in dollars. */
  loungeVisitValue: integer("lounge_visit_value").notNull().default(25),
  ownedCards: jsonb("owned_cards").$type<string[]>().notNull().default([]),
  preferredAirlines: jsonb("preferred_airlines").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

// ---------- Programs: seeded ortho programs plus any an applicant adds ----------
export const programs = pgTable(
  "programs",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    hospital: text("hospital"),
    address: text("address"),
    city: text("city").notNull(),
    state: text("state").notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    specialty: text("specialty").notNull().default("orthopaedic_surgery"),
    website: text("website"),
    /** "seed" (src/data/ortho-programs.ts), "places" (Google Places), or "manual". */
    source: text("source").notNull().default("seed"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("programs_state_idx").on(t.state)],
);
export type Program = typeof programs.$inferSelect;

// ---------- Interviews ----------
export const interviewFormat = pgEnum("interview_format", ["in_person", "virtual"]);
export const interviewStatus = pgEnum("interview_status", ["invited", "scheduled", "waitlisted", "completed", "cancelled"]);

export const interviews = pgTable(
  "interviews",
  {
    id: id(),
    userId: userId(),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "restrict" }),
    /** Local date of the interview day, YYYY-MM-DD. All times are local to the program. */
    date: text("date").notNull(),
    startTime: text("start_time"), // HH:MM
    endTime: text("end_time"),
    format: interviewFormat("format").notNull().default("in_person"),
    status: interviewStatus("status").notNull().default("scheduled"),
    /** Pre-interview dinner / social, local date and time. */
    socialDate: text("social_date"),
    socialTime: text("social_time"),
    /** Where to show up, when it isn't the program's main hospital. Geocoded into lat/lng. */
    address: text("address"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** IATA code to fly into, when they'd rather not use the nearest airport. */
    airport: text("airport"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("interviews_user_id_idx").on(t.userId)],
);
export type Interview = typeof interviews.$inferSelect;

// ---------- Flight picks: one per itinerary leg ----------
/**
 * Legs are worked out from the interview list each time (see lib/itinerary.ts); a pick is keyed by the leg's
 * stable key ("home>abc", "abc>def", "def>home"), so adding an interview elsewhere doesn't lose it.
 */
export const flightSelections = pgTable(
  "flight_selections",
  {
    id: id(),
    userId: userId(),
    legKey: text("leg_key").notNull(),
    offer: jsonb("offer").$type<FlightOffer>().notNull(),
    status: text("status").notNull().default("tentative"), // tentative | booked
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("flight_selections_user_leg_idx").on(t.userId, t.legKey)],
);
export type FlightSelection = typeof flightSelections.$inferSelect;

// ---------- Caches for paid APIs ----------
export const apiCache = pgTable("api_cache", {
  key: text("key").primaryKey(),
  data: jsonb("data").notNull(),
  fetchedAt: timestamp("fetched_at", { mode: "date" }).notNull().defaultNow(),
});

// ---------- Helper conversations (same shape as doctor-tracker) ----------
export const agentThreads = pgTable("agent_threads", {
  id: text("id").primaryKey(), // AG-UI threadId
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  messages: jsonb("messages").$type<unknown[]>().notNull().default([]),
  seenIds: jsonb("seen_ids").$type<string[]>().notNull().default([]),
  pendingResults: jsonb("pending_results").$type<unknown[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});
