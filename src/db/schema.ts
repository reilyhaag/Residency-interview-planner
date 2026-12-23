import {
  boolean,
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
import type { HotelOption } from "@/lib/hotel-types";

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
  /** Which orthopaedic fellowship they're interviewing for (lib/fellowships.ts); filters the program list. */
  fellowshipType: text("fellowship_type").notNull().default("sports_medicine"),
  homeAirport: text("home_airport"), // IATA, e.g. "ORD"
  homeAddress: text("home_address"),
  homeLat: doublePrecision("home_lat"),
  homeLng: doublePrecision("home_lng"),
  cabin: text("cabin").notNull().default("economy"),
  maxStops: integer("max_stops").notNull().default(1),
  /** Anything within this many hours' drive of home base is driven, not flown. */
  maxDriveHours: doublePrecision("max_drive_hours").notNull().default(4),
  checkedBags: integer("checked_bags").notNull().default(0),
  /** Highest annual fee they'd consider for a new card, in dollars. */
  maxAnnualFee: integer("max_annual_fee").notNull().default(1000),
  /** What a lounge visit is worth to them, in dollars. */
  loungeVisitValue: integer("lounge_visit_value").notNull().default(40),
  /** People who'd usually come into lounges with them (0-2): guest rules differ a lot between cards. */
  loungeGuests: integer("lounge_guests").notNull().default(0),
  ownedCards: jsonb("owned_cards").$type<string[]>().notNull().default([]),
  /** Welcome offers they've been shown (card id -> points); personalized offers beat the typical ones. */
  welcomeOffers: jsonb("welcome_offers").$type<Record<string, number>>().notNull().default({}),
  preferredAirlines: jsonb("preferred_airlines").$type<string[]>().notNull().default([]),
  /** Airlines they won't fly: left out of flight picks and lounge math. */
  avoidedAirlines: jsonb("avoided_airlines").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

// ---------- Programs: seeded fellowship programs plus any an applicant adds ----------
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
    /** Fellowship type key (lib/fellowships.ts), e.g. "sports_medicine". */
    specialty: text("specialty").notNull().default("sports_medicine"),
    website: text("website"),
    /** "seed" (src/data/fellowship-programs.json), "places" (Google Places), or "manual". */
    source: text("source").notNull().default("seed"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("programs_state_idx").on(t.state), index("programs_specialty_idx").on(t.specialty), index("programs_created_by_idx").on(t.createdBy)],
);
export type Program = typeof programs.$inferSelect;

// ---------- Interviews: one per program, each with any number of events ----------
export const interviewStatus = pgEnum("interview_status", ["invited", "scheduled", "waitlisted", "completed", "cancelled"]);

export const interviews = pgTable(
  "interviews",
  {
    id: id(),
    userId: userId(),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "restrict" }),
    status: interviewStatus("status").notNull().default("scheduled"),
    /** Where to show up, when it isn't the program's main hospital. Geocoded into lat/lng. */
    address: text("address"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** IATA code to fly into, when they'd rather not use the nearest airport. */
    airport: text("airport"),
    /** From the interview before: null = automatic (stay out only for back-to-back days), true = stay out, false = go home. */
    continueFromPrevious: boolean("continue_from_previous"),
    /** Driving in from home, but staying near the interview the night before (an early start). */
    hotelNightBefore: boolean("hotel_night_before").notNull().default(false),
    notes: text("notes"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("interviews_user_id_idx").on(t.userId)],
);
export type Interview = typeof interviews.$inferSelect;

export const eventKind = pgEnum("event_kind", ["interview", "social", "tour", "second_look", "other"]);

/** The interview day, a pre-interview dinner, a tour, a second look. Dates and times are local to the program. */
export const interviewEvents = pgTable(
  "interview_events",
  {
    id: id(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    kind: eventKind("kind").notNull().default("interview"),
    title: text("title"),
    date: text("date").notNull(), // YYYY-MM-DD
    startTime: text("start_time"), // HH:MM
    endTime: text("end_time"),
    inPerson: boolean("in_person").notNull().default(true),
    location: text("location"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("interview_events_interview_id_idx").on(t.interviewId)],
);
export type InterviewEvent = typeof interviewEvents.$inferSelect;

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
    /** What they actually paid, once booked (whole dollars). Overrides the searched fare everywhere. */
    paidPrice: integer("paid_price"),
    /** They know this flight lands too late or leaves mid-interview and are taking it anyway: noted, not flagged. */
    riskAccepted: boolean("risk_accepted").notNull().default(false),
    /** Something wrong with the booking they want flagged until it's sorted. */
    problem: text("problem"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("flight_selections_user_leg_idx").on(t.userId, t.legKey)],
);
export type FlightSelection = typeof flightSelections.$inferSelect;

// ---------- Hotel picks: one per stay (interview + check-in date) ----------
export const hotelSelections = pgTable(
  "hotel_selections",
  {
    id: id(),
    userId: userId(),
    stayKey: text("stay_key").notNull(),
    checkIn: text("check_in").notNull(),
    checkOut: text("check_out").notNull(),
    hotel: jsonb("hotel").$type<HotelOption>().notNull(),
    status: text("status").notNull().default("tentative"), // tentative | booked
    /** What the whole stay actually cost, once booked (whole dollars). */
    paidPrice: integer("paid_price"),
    /** Something wrong with the booking they want flagged until it's sorted (e.g. "Payment failed twice"). */
    problem: text("problem"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("hotel_selections_user_stay_idx").on(t.userId, t.stayKey)],
);
export type HotelSelection = typeof hotelSelections.$inferSelect;

// ---------- Rental cars: one per trip, entered by them (no rental search is connected) ----------
export const rentalCars = pgTable(
  "rental_cars",
  {
    id: id(),
    userId: userId(),
    /** Any interview on the trip; the rental shows on whichever trip that interview is on. */
    interviewId: text("interview_id").notNull(),
    company: text("company").notNull(),
    pickup: text("pickup").notNull(), // airport code or place
    pickupDate: text("pickup_date").notNull(), // YYYY-MM-DD
    dropoff: text("dropoff").notNull(),
    dropoffDate: text("dropoff_date").notNull(),
    /** Total for the rental, whole dollars. */
    price: integer("price"),
    status: text("status").notNull().default("tentative"), // tentative | booked
    confirmation: text("confirmation"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("rental_cars_user_interview_idx").on(t.userId, t.interviewId)],
);
export type RentalCar = typeof rentalCars.$inferSelect;

// ---------- Invites: sign-up is invite-only, run by admins ----------
export const invites = pgTable("invites", {
  email: text("email").primaryKey(), // lower-cased
  invitedBy: text("invited_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});
export type Invite = typeof invites.$inferSelect;

// ---------- Caches for paid APIs ----------
export const apiCache = pgTable("api_cache", {
  key: text("key").primaryKey(),
  data: jsonb("data").notNull(),
  fetchedAt: timestamp("fetched_at", { mode: "date" }).notNull().defaultNow(),
});

// ---------- Daily usage of paid services, and sign-in email limits (lib/usage.ts) ----------
export const usageCounters = pgTable(
  "usage_counters",
  {
    key: text("key").notNull(), // "user:<id>", "app", "email:<address>"
    bucket: text("bucket").notNull(), // a day (YYYY-MM-DD) or an hour (YYYY-MM-DDTHH)
    kind: text("kind").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.bucket, t.kind] })],
);

// ---------- Helper conversations (same shape as doctor-tracker) ----------
export const agentThreads = pgTable(
  "agent_threads",
  {
    id: text("id").primaryKey(), // AG-UI threadId
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    messages: jsonb("messages").$type<unknown[]>().notNull().default([]),
    seenIds: jsonb("seen_ids").$type<string[]>().notNull().default([]),
    pendingResults: jsonb("pending_results").$type<unknown[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("agent_threads_user_idx").on(t.userId, t.updatedAt)],
);

// ---------- Feedback about the app itself (same shape as doctor-tracker) ----------
export const feedbackType = pgEnum("feedback_type", ["idea", "problem", "other"]);
export const feedbackImportance = pgEnum("feedback_importance", ["nice_to_have", "would_help", "important"]);
export const feedbackStatus = pgEnum("feedback_status", ["new", "planned", "done", "declined"]);

/** A feature request or problem report about Interview Planner, from the Feedback page or worked out with the helper. */
export const feedback = pgTable(
  "feedback",
  {
    id: id(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    type: feedbackType("type").notNull().default("idea"),
    title: text("title").notNull(),
    /** What they want, in a sentence or two. */
    summary: text("summary").notNull(),
    /** What's hard or wrong today: the need behind the request. */
    problem: text("problem"),
    /** When it comes up: what they were doing, how often. */
    situation: text("situation"),
    /** How they'd like it to work, in their words. */
    idealOutcome: text("ideal_outcome"),
    importance: feedbackImportance("importance").notNull().default("would_help"),
    /** The page they were on, e.g. "/trips/leg?key=…". */
    page: text("page"),
    source: text("source").notNull().default("form"), // "form" | "helper"
    status: feedbackStatus("status").notNull().default("new"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("feedback_user_id_idx").on(t.userId, t.createdAt), index("feedback_created_at_idx").on(t.createdAt)],
);
export type Feedback = typeof feedback.$inferSelect;
