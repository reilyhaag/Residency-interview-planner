// Tools that run in the browser (cards the applicant answers). Shared by the client (registration) and the
// server (names, so it knows to pause the run).
import { z } from "zod";

const offer = z.object({
  id: z.string(),
  provider: z.enum(["google", "duffel", "sample"]),
  price: z.number(),
  currency: z.string(),
  airline: z.string(),
  airlineName: z.string(),
  from: z.string(),
  to: z.string(),
  departLocal: z.string(),
  arriveLocal: z.string(),
  durationMin: z.number(),
  stops: z.number(),
  segments: z.array(
    z.object({
      carrier: z.string(),
      carrierName: z.string(),
      flightNumber: z.string(),
      from: z.string(),
      to: z.string(),
      departLocal: z.string(),
      arriveLocal: z.string(),
      durationMin: z.number(),
    }),
  ),
  cabin: z.string(),
});

export const proposeFlightSchema = z.object({
  leg_key: z.string(),
  why: z.string().describe("One short sentence on why this flight"),
  offer: offer.describe("The offer exactly as search_flights returned it"),
});

export const askChoiceSchema = z.object({
  question: z.string(),
  options: z.array(z.object({ label: z.string(), detail: z.string().optional() })).min(2).max(6),
});

const event = z.object({
  kind: z.enum(["interview", "social", "tour", "second_look", "other"]).describe("interview = the interview day; social = dinner or happy hour"),
  title: z.string().optional(),
  date: z.string().describe("YYYY-MM-DD, local to the program"),
  startTime: z.string().optional().describe("HH:MM 24h local; interview days default 07:00"),
  endTime: z.string().optional().describe("HH:MM 24h local; interview days default 16:00"),
  inPerson: z.boolean().describe("false for virtual events"),
  location: z.string().optional(),
});
const place = z.object({
  name: z.string(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  placeId: z.string().optional(),
});

export const proposeInterviewsSchema = z.object({
  interviews: z
    .array(
      z.object({
        label: z.string().describe("Program name shown on the card"),
        programId: z.string().optional().describe("From search_programs, when the program is on the list"),
        place: place.optional().describe("From search_hospitals, when it isn't on the list"),
        status: z.enum(["invited", "scheduled", "waitlisted"]).optional(),
        events: z.array(event).min(1),
      }),
    )
    .min(1)
    .max(30),
});

export const proposeEventsSchema = z.object({
  interviewId: z.string(),
  interviewLabel: z.string(),
  events: z.array(event).min(1).max(10),
});

export const proposeInterviewUpdateSchema = z.object({
  interviewId: z.string(),
  interviewLabel: z.string(),
  why: z.string().optional(),
  status: z.enum(["invited", "scheduled", "waitlisted", "completed", "cancelled"]).optional(),
  address: z.string().optional().describe("Where to show up, if not the program's main hospital. Empty string clears it."),
  airport: z.string().optional().describe("IATA code to fly into. Empty string = automatic."),
  notes: z.string().optional(),
  continueFromPrevious: z.enum(["auto", "stay", "home"]).optional().describe("Stay on the road from the interview before, go home, or automatic"),
});

export const proposeTripPlanSchema = z.object({
  title: z.string().describe('e.g. "Stay in New England Feb 8–11"'),
  summary: z.string().describe("Two or three sentences: what changes and what it saves"),
  gaps: z
    .array(z.object({ interviewId: z.string(), label: z.string(), stay: z.boolean().nullable().describe("true = stay on the road before this interview, false = go home, null = automatic") }))
    .optional(),
  flights: z.array(z.object({ legKey: z.string(), offer })).optional().describe("Offers exactly as search_flights returned them"),
});

export const proposeHomeBaseSchema = z.object({
  address: z.string().optional(),
  airport: z.string().optional().describe("IATA code"),
  maxDriveHours: z.number().optional(),
});

export const proposeHotelSchema = z.object({
  stay: z.object({ key: z.string(), checkIn: z.string(), checkOut: z.string(), nights: z.number() }),
  interviewLabel: z.string(),
  why: z.string().optional(),
  hotel: z
    .object({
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
    })
    .describe("Exactly as search_hotels returned it"),
});

export const confirmFeedbackSchema = z.object({
  type: z.enum(["idea", "problem", "other"]).describe('"problem" for something broken or confusing, otherwise "idea"'),
  title: z.string().describe('A short plain name for the change, e.g. "Show lounge access at connections"'),
  summary: z.string().describe("One or two sentences: what they want and why"),
  problem: z.string().optional().describe("What's hard or wrong today, in their words"),
  situation: z.string().optional().describe("When it comes up: what they were doing, how often"),
  idealOutcome: z.string().optional().describe("How they'd like it to work"),
  importance: z.enum(["nice_to_have", "would_help", "important"]),
  page: z.string().optional().describe("The page they were on, from the context"),
});

export const FRONTEND_TOOLS = {
  confirm_feedback:
    "Show them a write-up of their idea or problem with the app, to send to the people who build it. Use it only after asking about it (see the feedback steps). They tap Send or Not now. The result says what they did.",
  propose_hotel: "Show a card proposing one hotel for a stay (from search_hotels). They tap Pick or Not now. They book it themselves.",
  propose_interviews:
    "Show a card to add one or more interviews (each with its events). Use programId from search_programs, or place from search_hospitals for anything not on the list. They tap Add or Not now; nothing is saved otherwise.",
  propose_events: "Show a card to add events (dinner, tour, second look, extra day) to an existing interview. They tap Add or Not now.",
  propose_interview_update:
    "Show a card to change an existing interview: status, where to show up, airport, notes, or stay-on-the-road vs go-home from the interview before. Send only the fields that change. They tap Save or Not now.",
  propose_trip_plan:
    "Suggest a trip plan as one card: stay-or-go-home choices for gaps and/or a flight for each leg. Search flights first and pass offers exactly as returned. They tap Apply or Not now.",
  propose_home_base: "Show a card to set their home base address, home airport or drive limit. They tap Save or Not now.",
  propose_flight:
    "Show a card proposing one flight for a leg. They tap Pick or Not now. Nothing is saved unless they tap Pick. The result says what they did.",
  ask_choice: "Ask one question with 2–6 buttons (concrete answers). The result is the button tapped, or what they typed instead.",
} as const;

export const OPEN_PAGE_TOOL = "open_page";
export const openPageSchema = z.object({
  path: z.string().describe('An app path: "/", "/interviews", "/interviews/<id>", "/trips", "/trips/leg?key=<leg key>", "/cards", "/programs", "/settings"'),
});
export const OPEN_PAGE_DESCRIPTION = "Take them to a page in the app, e.g. the flight picker for a leg, a trip, or the cards page.";
