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

export const FRONTEND_TOOLS = {
  propose_flight:
    "Show a card proposing one flight for a leg. They tap Pick or Not now. Nothing is saved unless they tap Pick. The result says what they did.",
  ask_choice: "Ask one question with 2–6 buttons (concrete answers). The result is the button tapped, or what they typed instead.",
} as const;

export const OPEN_PAGE_TOOL = "open_page";
export const openPageSchema = z.object({
  path: z.string().describe('An app path: "/", "/interviews", "/interviews/<id>", "/trips", "/trips/leg?key=<leg key>", "/cards", "/programs", "/settings"'),
});
export const OPEN_PAGE_DESCRIPTION = "Take them to a page in the app, e.g. the flight picker for a leg, a trip, or the cards page.";
