import "server-only";
import { z } from "zod";
import { cardPrefs, costOf, legFare, getInterview, getSeasonPlan, picksOf, searchPrograms, seasonFlights, shortName } from "@/lib/data";
import { rankHotels, searchHotels } from "@/lib/hotels";
import { FELLOWSHIP_TYPES, type FellowshipType } from "@/lib/fellowships";
import { searchFlights } from "@/lib/flights";
import { groundOptions, hasGoogleMaps, searchHospitals } from "@/lib/google/maps";
import { airportByCode, distanceKm } from "@/lib/geo";
import { UsageLimitError } from "@/lib/usage";
import { findIssues } from "@/lib/issues";
import { daysBetween, LAND_BEFORE_MIN, legNeedsLook, missedOptional, pickProblem, rankOffers } from "@/lib/itinerary";
import { offerRisk, riskCost } from "@/lib/flights/risk";
import { FEEDBACK_STATUS_LABELS, listFeedback } from "@/lib/feedback";
import { bestAboveLimit, loungeMap, recommendCards } from "@/lib/cards/recommend";
import { LOUNGES_CHECKED, TERMS_CHECKED } from "@/lib/cards/catalog";
import { localToInstant, tzForState } from "@/lib/timezones";

export type AgentUser = { userId: string; email: string };

type ServerTool<S extends z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  /** Runs as the signed-in user; must only read their own records. */
  run: (input: z.infer<S>, user: AgentUser) => Promise<unknown>;
};
const tool = <S extends z.ZodType>(t: ServerTool<S>) => t as unknown as ServerTool<z.ZodType>;

export const serverTools = [
  tool({
    name: "get_season",
    description:
      "The whole plan in one call: home base and travel rules, every trip with its legs (leg key, airports, date, when they're free to leave, when they must land, mode, picked flight), drives from home, gaps between interviews, and problems (overlapping interviews, legs no flight can make, picked flights that land too late or leave mid-interview, costly gaps, picks left over from old plans). Start here for most questions.",
    schema: z.object({}),
    run: async (_, user) => {
      const s = await getSeasonPlan(user.userId);
      const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
      return {
        fellowship: FELLOWSHIP_TYPES[s.profile.fellowshipType as FellowshipType] ?? s.profile.fellowshipType,
        home: { airport: s.profile.homeAirport, address: s.profile.homeAddress, maxDriveHours: s.profile.maxDriveHours },
        cost: costOf(s),
        trips: s.plan.trips.map((t) => ({
          trip: t.index + 1,
          cost: costOf(s, t.index),
          hotelStays: s.stays
            .filter((x) => x.tripIndex === t.index)
            .map((x) => {
              const h = s.hotelPicks.get(x.key);
              return { key: x.key, checkIn: x.checkIn, checkOut: x.checkOut, nights: x.nights, picked: h ? { name: h.hotel.name, total: h.paidPrice ?? h.hotel.total, paid: h.paidPrice != null, nightly: h.hotel.nightly, status: h.status } : null };
            }),
          interviews: t.stops.map((x) => ({ id: x.interviewId, name: labels.get(x.interviewId), firstDay: x.firstDate, mustLandBy: x.mustArriveBy, freeFrom: x.freeFrom, optionalEvents: x.optional })),
          legs: t.legs.map((l) => {
            const pick = s.picks.get(l.key);
            return {
              key: l.key,
              mode: l.mode,
              from: l.fromAirport,
              to: l.toAirport,
              date: l.date,
              leaveAfter: l.earliestDepart,
              mustLandBy: l.mustArrive,
              noFlightMakesIt: !pick && legNeedsLook(l, t.stops),
              picked: pick
                ? {
                    from: pick.offer.from,
                    to: pick.offer.to,
                    problem: pickProblem(pick.offer, l, l.from.kind === "stop" ? t.stops.find((x) => x.interviewId === (l.from as { interviewId: string }).interviewId) : null),
                    airline: pick.offer.airlineName, flights: pick.offer.segments.map((x) => x.flightNumber).join("+"), depart: pick.offer.departLocal, arrive: pick.offer.arriveLocal, price: pick.paidPrice ?? pick.offer.price, paid: pick.paidPrice != null, status: pick.status,
                  }
                : null,
              // "searched": the cheapest real fare found for this leg; "estimate": a rough guess from distance.
              likelyFare: l.mode === "fly" && !pick ? legFare(s, l) : undefined,
            };
          }),
        })),
        drivesFromHome: s.plan.local.map((x) => ({ id: x.interviewId, name: labels.get(x.interviewId), day: x.firstDate })),
        gaps: s.plan.gaps.map((g) => ({ beforeInterview: labels.get(g.interviewId), interviewId: g.interviewId, freeDays: g.freeDays, stayOnRoad: g.stayOnRoad, automatic: g.automatic })),
        problems: findIssues(s.plan, labels, picksOf(s)).map(({ kind, title, detail }) => ({ kind, title, detail })),
      };
    },
  }),
  tool({
    name: "get_interview",
    description: "One interview: program, hospital, location, status, notes and every event (date, times, in person or virtual).",
    schema: z.object({ interview_id: z.string() }),
    run: async ({ interview_id }, user) => {
      const r = await getInterview(user.userId, interview_id);
      if (!r) return "Not found.";
      return {
        id: r.interview.id,
        program: r.program.name,
        hospital: r.program.hospital,
        city: r.program.city,
        state: r.program.state,
        address: r.interview.address,
        airportOverride: r.interview.airport,
        status: r.interview.status,
        notes: r.interview.notes,
        events: r.events.map((e) => ({ kind: e.kind, title: e.title, date: e.date, start: e.startTime, end: e.endTime, inPerson: e.inPerson, location: e.location })),
      };
    },
  }),
  tool({
    name: "search_programs",
    description: "Search fellowship programs of their type by name, hospital, city or state. Returns ids to use when adding interviews.",
    schema: z.object({ query: z.string() }),
    run: async ({ query }, user) => (await searchPrograms(user.userId, query, 10)).map((p) => ({ id: p.id, name: p.name, hospital: p.hospital, city: p.city, state: p.state })),
  }),
  tool({
    name: "search_hospitals",
    description:
      "Find a hospital or clinic on Google Maps (e.g. 'Hoag Orthopedic Institute Irvine', 'Kaiser Permanente Anaheim'). Use it for interviews not in search_programs; pass the result as place in propose_interviews.",
    schema: z.object({ query: z.string() }),
    run: async ({ query }) => {
      if (!hasGoogleMaps()) return "Google Maps isn't set up, so hospitals can't be looked up. Add it by name only (place with just a name), and they can set the address later.";
      const hits = await searchHospitals(query);
      return hits.length ? hits : "No matches.";
    },
  }),
  tool({
    name: "search_flights",
    description:
      "Search one-way flights for a leg of the plan (by leg_key from get_season), optionally from/to a nearby alternate airport or on another date. Returns the best options first, each with any real problem (lands after the deadline, or leaves before the interview it departs from ends), its estimated disruption risk and any optional events it skips, plus the full offer to pass to propose_flight.",
    schema: z.object({
      leg_key: z.string(),
      from: z.string().optional().describe("Alternate origin airport code"),
      to: z.string().optional().describe("Alternate destination airport code"),
      date: z.string().optional().describe("YYYY-MM-DD, to try another day"),
    }),
    run: async ({ leg_key, from, to, date }, user) => {
      const s = await getSeasonPlan(user.userId);
      const leg = s.legs.find((l) => l.key === leg_key);
      if (!leg || !leg.fromAirport || !leg.toAirport) return "No such flying leg. Call get_season for leg keys.";
      const near = (code: string | undefined, base: string) => {
        if (!code) return base;
        const a = airportByCode(code);
        const b = airportByCode(base);
        return a && b && distanceKm(a, b) <= 200 ? a.iata : null;
      };
      const f = near(from, leg.fromAirport);
      const t = near(to, leg.toAirport);
      if (!f || !t) return "Alternate airports must be within about 120 miles of the leg's own.";
      if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Math.abs(daysBetween(leg.date, date)) > 2)) return "Other days must be within two days of the leg's date.";
      let result;
      try {
        result = await searchFlights({ from: f, to: t, date: date ?? leg.date, cabin: s.profile.cabin as "economy", maxStops: s.profile.maxStops }, user.userId);
      } catch (e) {
        if (e instanceof UsageLimitError) return "Today's limit of new flight searches is used up. Searches already run still work; say so and suggest the Google Flights links on the leg page.";
        throw e;
      }
      const risks = new Map(result.offers.map((o) => [o.id, offerRisk(o)]));
      const fromStop = leg.from.kind === "stop" ? s.plan.trips.flatMap((x) => x.stops).find((x) => x.interviewId === (leg.from as { interviewId: string }).interviewId) : null;
      const problemOf = (o: { departLocal: string; arriveLocal: string }) => pickProblem(o, leg, fromStop);
      const ranked = rankOffers(result.offers, leg, s.profile.preferredAirlines, s.profile.avoidedAirlines, (o) => riskCost(risks.get(o.id)!), (o) => problemOf(o) != null).slice(0, 8);
      return {
        sampleFares: result.sample,
        mustLandBy: leg.mustArrive,
        note: `mustLandBy is ${LAND_BEFORE_MIN} minutes before the interview. Any flight without a problem works; which one is their call.`,
        riskNote: "risk.disruptPct: estimated chance of a cancellation, bump or missed connection. highCancel names an airline that cancels unusually often. missesOptional lists optional events (dinners, tours, second looks) the flight would skip; only the interview is required.",
        offers: ranked.map(({ score: _s, fits: _f, ...o }) => ({
          ...o,
          problem: problemOf(o),
          risk: risks.get(o.id),
          missesOptional: missedOptional(o, leg).map((e) => ({ kind: e.kind, start: e.start })),
        })),
      };
    },
  }),
  tool({
    name: "search_hotels",
    description:
      "Hotel nights the trips need (stay key, check-in/out, nights) and hotels near the interview for one of them: price per night and total, distance in miles, stars, rating. Pass stay_key from a previous call, or omit it to list the stays. Pass name to find a specific hotel by name in that city. Pass a hotel to propose_hotel exactly as returned.",
    schema: z.object({ stay_key: z.string().optional(), name: z.string().optional().describe("A hotel's name, e.g. Hotel Nikko") }),
    run: async ({ stay_key, name }, user) => {
      const s = await getSeasonPlan(user.userId);
      const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
      if (!stay_key)
        return s.stays.map((x) => ({ key: x.key, interview: labels.get(x.interviewId), checkIn: x.checkIn, checkOut: x.checkOut, nights: x.nights, picked: s.hotelPicks.get(x.key)?.hotel.name ?? null }));
      const stay = s.stays.find((x) => x.key === stay_key);
      if (!stay) return "No such stay. Call without stay_key to list them.";
      const row = s.rows.find((r) => r.interview.id === stay.interviewId)!;
      const place = row.interview.address || [row.program.hospital ?? row.program.name, row.program.city, row.program.state].filter(Boolean).join(", ");
      let result;
      try {
        result = await searchHotels({ near: stay.location, place, checkIn: stay.checkIn, checkOut: stay.checkOut, name, city: [row.program.city, row.program.state].filter(Boolean).join(", ") }, user.userId);
      } catch (e) {
        if (e instanceof UsageLimitError) return "Today's limit of new hotel searches is used up. Say so; searches already run still work.";
        throw e;
      }
      return { stay: { key: stay.key, checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, near: place }, sample: result.sample, hotels: (name ? result.hotels : rankHotels(result.hotels)).slice(0, 8) };
    },
  }),
  tool({
    name: "ground_options",
    description: "Drive, transit and rideshare times and costs between a leg's airports and the interview or home at each end (Google Maps).",
    schema: z.object({ leg_key: z.string() }),
    run: async ({ leg_key }, user) => {
      const s = await getSeasonPlan(user.userId);
      const leg = s.legs.find((l) => l.key === leg_key);
      if (!leg) return "No such leg.";
      const trip = s.plan.trips[leg.tripIndex];
      const stop = (end: typeof leg.from) => (end.kind === "stop" ? trip.stops.find((x) => x.interviewId === (end as { interviewId: string }).interviewId) : undefined);
      const home = s.profile.homeLat != null && s.profile.homeLng != null ? { lat: s.profile.homeLat, lng: s.profile.homeLng } : null;
      const a = airportByCode(leg.fromAirport);
      const b = airportByCode(leg.toAirport);
      const fromLoc = stop(leg.from)?.location ?? (leg.from.kind === "home" ? home : null);
      const toLoc = stop(leg.to)?.location ?? (leg.to.kind === "home" ? home : null);
      const pick = s.picks.get(leg.key);
      return {
        toAirport: a && fromLoc ? await groundOptions(fromLoc, a, { arrive: localToInstant(pick?.offer.departLocal ?? leg.earliestDepart, tzForState(stop(leg.from)?.state ?? a.state)) }) : null,
        fromAirport: b && toLoc ? await groundOptions(b, toLoc, { depart: localToInstant(pick?.offer.arriveLocal ?? leg.latestArrive, tzForState(stop(leg.to)?.state ?? b.state)) }) : null,
      };
    },
  }),
  tool({
    name: "list_my_feedback",
    description:
      "List the ideas and problem reports they've already sent about the app (newest first), with status. Check it before writing up new feedback, so you can point out a request they already sent instead of sending it twice.",
    schema: z.object({}),
    run: async (_, user) => {
      const rows = await listFeedback({ id: user.userId, email: user.email }, { mine: true, limit: 20 });
      if (!rows.length) return "They haven't sent any feedback yet.";
      return rows.map((f) => ({ title: f.title, summary: f.summary, sent: f.createdAt.toISOString().slice(0, 10), status: FEEDBACK_STATUS_LABELS[f.status] }));
    },
  }),
  tool({
    name: "recommend_cards",
    description: `Score travel credit cards against this season's flights (picked flights, plus estimates for unpicked legs): welcome offers, points, credits they'd use, lounge visits at their actual airports (by terminal and airline, Priority Pass included, Sky Club caps), guests, bag savings, minus fees; plus every lounge at each airport they'll wait in. Card terms last checked ${TERMS_CHECKED}; use web_search to confirm current offers before advising an application.`,
    schema: z.object({}),
    run: async (_, user) => {
      const s = await getSeasonPlan(user.userId);
      const flights = seasonFlights(s);
      const scores = recommendCards(flights, cardPrefs(s));
      const cards = scores.slice(0, 6).map((x) => ({
        card: x.card.name,
        annualFee: x.card.annualFee,
        firstYearNet: x.net,
        laterYearsNet: x.ongoingNet,
        pointsValue: x.pointsValue,
        welcomeOffer: x.welcomeValue,
        credits: x.creditsValue,
        loungeVisits: x.loungeVisits.map((v) => ({ airport: v.airport, date: v.date, lounge: v.label, where: v.where, reach: v.reach })),
        guestValue: x.guestValue,
        bagSavings: x.bagSavings,
        owned: x.owned,
        overBudget: x.overBudget,
        reasons: x.reasons,
      }));
      const above = bestAboveLimit(scores);
      return {
        cards,
        aboveFeeLimit: above ? { card: above.card.name, annualFee: above.card.annualFee, net: above.net } : null,
        loungesByAirport: loungeMap(flights).map((a) => ({ airport: a.airport, departures: a.visits, lounges: a.sites.map((x) => ({ lounge: x.label, where: x.where, reach: x.reach })) })),
        loungesChecked: LOUNGES_CHECKED,
      };
    },
  }),
];
