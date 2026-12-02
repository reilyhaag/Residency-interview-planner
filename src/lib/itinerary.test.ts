import { describe, expect, it } from "vitest";
import { addDays, addMinutes, daysBetween, planTrips, rankOffers, windowTooShort, type PlannerEvent, type PlannerInterview } from "./itinerary";

const day = (date: string, over: Partial<PlannerEvent> = {}): PlannerEvent => ({ kind: "interview", date, startTime: "07:00", endTime: "16:00", inPerson: true, ...over });

const iv = (id: string, date: string, loc: { lat: number; lng: number }, over: Partial<PlannerInterview> = {}): PlannerInterview => ({
  id,
  programName: id.toUpperCase(),
  city: "City",
  state: "XX",
  status: "scheduled",
  ...loc,
  events: [day(date)],
  ...over,
});

// Home base UCLA. Real places.
const home = { airport: "LAX", lat: 34.0663, lng: -118.4455, maxDriveHours: 4 };
const BOS = { lat: 42.3632, lng: -71.0686 };
const PVD = { lat: 41.8113, lng: -71.4085 };
const WOR = { lat: 42.2771, lng: -71.7611 };
const STANFORD = { lat: 37.4331, lng: -122.1752 };
const COLUMBIA = { lat: 40.8406, lng: -73.942 };
const HOAG = { lat: 33.6604, lng: -117.779 };
const SD = { lat: 32.79, lng: -117.1 };

describe("date helpers", () => {
  it("adds days and minutes across month ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMinutes("2026-12-10T23:30", 45)).toBe("2026-12-11T00:15");
    expect(daysBetween("2026-12-10", "2026-12-13")).toBe(3);
  });
});

describe("planTrips", () => {
  it("flies to far interviews, arriving the evening before, and home after", () => {
    const { trips } = planTrips([iv("bos", "2027-02-19", BOS)], home);
    expect(trips).toHaveLength(1);
    expect(trips[0].legs.map((l) => [l.key, l.fromAirport, l.toAirport, l.date, l.mode])).toEqual([
      ["home>bos", "LAX", "BOS", "2027-02-18", "fly"],
      ["bos>home", "BOS", "LAX", "2027-02-19", "fly"],
    ]);
    expect(trips[0].legs[0].latestArrive).toBe("2027-02-18T21:30");
    expect(trips[0].legs[1].earliestDepart).toBe("2027-02-19T18:00");
  });

  it("treats interviews within the drive limit of home base as local drives, not trips", () => {
    const plan = planTrips([iv("hoag", "2027-02-26", HOAG), iv("sd", "2027-03-18", SD)], home);
    expect(plan.trips).toHaveLength(0);
    expect(plan.local.map((s) => s.interviewId)).toEqual(["hoag", "sd"]);
    // A tighter limit turns San Diego into a trip.
    expect(planTrips([iv("sd", "2027-03-18", SD)], { ...home, maxDriveHours: 2 }).trips).toHaveLength(1);
  });

  it("uses the real road time from the exact address when it's known", () => {
    // San Diego is under 4 hours on the straight-line estimate, but say traffic makes the real route 4.5 hours.
    const road = (a: { lat: number }, b: { lat: number }) => (a.lat === SD.lat || b.lat === SD.lat ? { hours: 4.5, miles: 130 } : null);
    const plan = planTrips([iv("sd", "2027-03-18", SD)], { ...home, road });
    expect(plan.local).toHaveLength(0);
    expect(plan.trips).toHaveLength(1);
  });

  it("stays on the road for back-to-back days and goes home when there's a free day", () => {
    const plan = planTrips([iv("brown", "2027-02-08", PVD), iv("harvard", "2027-02-10", BOS), iv("umass", "2027-02-11", WOR)], home);
    expect(plan.trips.map((t) => t.stops.map((s) => s.interviewId))).toEqual([["brown"], ["harvard", "umass"]]);
    expect(plan.trips[1].legs[1]).toMatchObject({ key: "harvard>umass", mode: "drive" });
    expect(plan.gaps).toEqual([
      { interviewId: "harvard", freeDays: 1, stayOnRoad: false, automatic: true },
      { interviewId: "umass", freeDays: 0, stayOnRoad: true, automatic: true },
    ]);
  });

  it("lets the applicant stay out over a gap", () => {
    const plan = planTrips([iv("brown", "2027-02-08", PVD), iv("harvard", "2027-02-10", BOS, { continueFromPrevious: true })], home);
    expect(plan.trips).toHaveLength(1);
    expect(plan.trips[0].legs.map((l) => l.key)).toEqual(["home>brown", "brown>harvard", "harvard>home"]);
  });

  it("plans around every in-person event and ignores virtual ones", () => {
    const { trips } = planTrips(
      [
        iv("col", "2027-02-28", COLUMBIA, {
          events: [
            day("2027-02-25", { kind: "social", startTime: "18:00", endTime: "19:00", inPerson: false }),
            day("2027-02-27", { kind: "social", startTime: "18:30", endTime: "20:30" }),
            day("2027-02-28", { endTime: "13:00" }),
            day("2027-02-28", { kind: "tour", startTime: "13:30", endTime: "14:30" }),
          ],
        }),
      ],
      home,
    );
    // In town 90 minutes before the Saturday dinner; free two hours after the Sunday tour.
    expect(trips[0].legs[0]).toMatchObject({ date: "2027-02-27", latestArrive: "2027-02-27T17:00" });
    expect(trips[0].legs[1]).toMatchObject({ date: "2027-02-28", earliestDepart: "2027-02-28T16:30" });
  });

  it("won't start a trip before a local interview that day is over, and flags windows too short to fly", () => {
    const plan = planTrips([iv("hoag", "2027-02-26", HOAG), iv("stanford", "2027-02-27", STANFORD), iv("columbia", "2027-02-28", COLUMBIA)], home);
    const [trip] = plan.trips;
    expect(trip.legs.map((l) => l.key)).toEqual(["home>stanford", "stanford>columbia", "columbia>home"]);
    expect(trip.legs[0].earliestDepart).toBe("2027-02-26T18:00");
    expect(windowTooShort(trip.legs[0])).toBe(false); // LA to San Jose fits in an evening
    expect(windowTooShort(trip.legs[1])).toBe(true); // Bay Area to New York does not: red-eye
  });

  it("skips cancelled interviews and honors an airport override", () => {
    const plan = planTrips([iv("c", "2027-02-02", BOS, { status: "cancelled" }), iv("col", "2027-02-28", COLUMBIA, { airport: "EWR" })], home);
    expect(plan.trips).toHaveLength(1);
    expect(plan.trips[0].legs[0].toAirport).toBe("EWR");
  });
});

describe("rankOffers", () => {
  const leg = { earliestDepart: "2026-12-09T06:00", latestArrive: "2026-12-09T21:30" };
  const o = (airline: string, price: number, departLocal: string, arriveLocal: string, stops = 0, durationMin = 150) => ({ airline, price, departLocal, arriveLocal, stops, durationMin });
  it("puts offers that fit the window first, then cheaper and faster", () => {
    const ranked = rankOffers(
      [o("UA", 99, "2026-12-09T20:30", "2026-12-09T23:40"), o("AA", 180, "2026-12-09T08:00", "2026-12-09T11:00"), o("DL", 150, "2026-12-09T09:00", "2026-12-09T14:00", 1, 300)],
      leg,
    );
    expect(ranked.map((r) => r.airline)).toEqual(["AA", "DL", "UA"]);
    expect(ranked[2].fits).toBe(false);
  });
  it("nudges preferred airlines ahead", () => {
    const ranked = rankOffers([o("AA", 150, "2026-12-09T08:00", "2026-12-09T11:00"), o("DL", 170, "2026-12-09T08:00", "2026-12-09T11:00")], leg, ["DL"]);
    expect(ranked[0].airline).toBe("DL");
  });
});

describe("unplaced interviews", () => {
  it("keeps interviews with no location or airport out of trips", () => {
    const plan = planTrips([iv("hoag", "2027-02-26", { lat: null as unknown as number, lng: null as unknown as number }), iv("bos", "2027-02-19", BOS)], home);
    expect(plan.unplaced.map((s) => s.interviewId)).toEqual(["hoag"]);
    expect(plan.trips.flatMap((t) => t.stops.map((s) => s.interviewId))).toEqual(["bos"]);
  });
});
