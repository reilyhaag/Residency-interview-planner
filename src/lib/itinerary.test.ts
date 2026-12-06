import { describe, expect, it } from "vitest";
import { addDays, addMinutes, daysBetween, missedOptional, pickProblem, planTrips, rankOffers, windowTooShort, type PlannerEvent, type PlannerInterview } from "./itinerary";
import { findIssues, pickIssues, placeStrayFlight } from "./issues";
import { carlessDrives, carRentalUrl } from "./rental";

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
    // Searched the day before, aiming to land that night; the hard deadline is 75 minutes before the 7 am interview.
    expect(trips[0].legs[0]).toMatchObject({ latestArrive: "2027-02-18T23:59", mustArrive: "2027-02-19T05:45" });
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
    // Fly Saturday for the dinner, but only the interview is a deadline; landing too late for the dinner is flagged.
    expect(trips[0].legs[0]).toMatchObject({ date: "2027-02-27", latestArrive: "2027-02-27T23:59", mustArrive: "2027-02-28T05:45" });
    expect(missedOptional({ departLocal: "2027-02-27T09:00", arriveLocal: "2027-02-27T16:30" }, trips[0].legs[0])).toEqual([]);
    expect(missedOptional({ departLocal: "2027-02-27T12:00", arriveLocal: "2027-02-27T19:00" }, trips[0].legs[0])).toHaveLength(1);
    // The tour after the interview is optional: leaving at 3 pm is allowed, and flagged.
    expect(trips[0].legs[1]).toMatchObject({ date: "2027-02-28", earliestDepart: "2027-02-28T15:00" });
    expect(trips[0].stops[0].freeFrom).toBe("2027-02-28T16:30");
  });

  it("won't start a trip before a local interview that day is over, and flags windows too short to fly", () => {
    const plan = planTrips([iv("hoag", "2027-02-26", HOAG), iv("stanford", "2027-02-27", STANFORD), iv("columbia", "2027-02-28", COLUMBIA)], home);
    const [trip] = plan.trips;
    expect(trip.legs.map((l) => l.key)).toEqual(["home>stanford", "stanford>columbia", "columbia>home"]);
    expect(trip.legs[0].earliestDepart).toBe("2027-02-26T18:00");
    expect(windowTooShort(trip.legs[0])).toBe(false); // LA to San Jose fits in an evening
    expect(windowTooShort(trip.legs[1])).toBe(true); // Bay Area to New York can't land the same night...
    expect(windowTooShort({ ...trip.legs[1], latestArrive: trip.legs[1].mustArrive! })).toBe(false); // ...but a red-eye makes 5:45 am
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

describe("fixed interview dates", () => {
  const eastHome = { airport: "BOS", lat: 42.3601, lng: -71.0589, maxDriveHours: 4 };
  it("flies home east the next morning when the evening is too short, instead of flagging it", () => {
    const plan = planTrips([iv("ucsf", "2027-02-24", STANFORD)], eastHome);
    const back = plan.trips[0].legs.at(-1)!;
    expect(back.date).toBe("2027-02-25");
    expect(windowTooShort(back)).toBe(false);
    expect(findIssues(plan, new Map())).toEqual([]);
  });

  it("flags two in-person interviews at the same time as an overlap, with no leg between them", () => {
    const plan = planTrips([iv("hss", "2027-01-14", COLUMBIA), iv("stanford", "2027-01-14", STANFORD)], home);
    expect(plan.conflicts).toEqual([{ a: "hss", b: "stanford", date: "2027-01-14" }]);
    expect(plan.trips.flatMap((t) => t.legs).some((l) => l.key === "hss>stanford")).toBe(false);
    expect(findIssues(plan, new Map()).map((i) => i.kind)).toContain("conflict");
  });

  it("never suggests moving a date or leaving an interview early", () => {
    // Stanford Saturday, Columbia Sunday: a red-eye. And a dinner the same evening across the country: too tight.
    const plan = planTrips(
      [
        iv("stanford", "2027-02-27", STANFORD),
        iv("columbia", "2027-02-28", COLUMBIA),
        iv("bu", "2027-03-05", BOS, { events: [day("2027-03-05")] }),
        iv("utah", "2027-03-05", { lat: 40.7608, lng: -111.891 }, { events: [day("2027-03-05", { kind: "social", startTime: "19:00", endTime: "21:00" }), day("2027-03-06")] }),
      ],
      home,
    );
    const text = findIssues(plan, new Map()).map((i) => i.detail).join(" ").toLowerCase();
    expect(text).not.toMatch(/move|reschedul|different date|another date|leave .*early|leave the .*interview/);
  });
});

describe("picks the plan moved away from", () => {
  const offer = (from: string, to: string, departLocal: string, arriveLocal: string) => ({ from, to, departLocal, arriveLocal, airlineName: "Delta", segments: [{ flightNumber: "DL1" }] });
  it("flags a picked flight that no longer fits, and one whose leg is gone", () => {
    const plan = planTrips([iv("bu", "2027-02-19", BOS)], home);
    const out = plan.trips[0].legs[0];
    const issues = pickIssues(plan, {
      flights: new Map([
        [out.key, { status: "booked", offer: offer("LAX", "BOS", "2027-02-18T23:00", "2027-02-19T07:30") }],
        // Another airport or an earlier day is their call: not flagged.
        [plan.trips[0].legs[1].key, { status: "tentative", offer: offer("PVD", "LAX", "2027-02-20T08:00", "2027-02-20T11:30") }],
        ["home>gone", { status: "tentative", offer: offer("LAX", "JFK", "2027-01-06T08:00", "2027-01-06T16:30") }],
      ]),
      hotels: new Map([["gone@2027-01-06", { status: "booked", checkIn: "2027-01-06", checkOut: "2027-01-08", hotel: { name: "Hyatt" } }]]),
      stays: [],
    });
    expect(issues.map((i) => i.kind)).toEqual(["pick-mismatch", "orphan-pick", "orphan-pick"]);
    expect(issues[0].detail).toContain("lands 7:30");
    expect(issues[0].detail).toContain("booked");
    expect(issues[2].detail).toContain("cancel it with the hotel");
  });
});

describe("avoided airlines", () => {
  it("ranks avoided airlines last", () => {
    const leg = { earliestDepart: "2026-12-09T06:00", latestArrive: "2026-12-09T21:30" };
    const o = (airline: string, price: number) => ({ airline, price, departLocal: "2026-12-09T08:00", arriveLocal: "2026-12-09T11:00", stops: 0, durationMin: 180 });
    expect(rankOffers([o("B6", 99), o("DL", 300)], leg, [], ["B6"]).map((r) => r.airline)).toEqual(["DL", "B6"]);
  });
});

describe("drives in the middle of a flown trip", () => {
  it("needs a car from the airport they flew into", () => {
    // Brown Monday, then Harvard Wednesday and UMass Thursday, staying out: fly into PVD, drive, fly home from BOS.
    const plan = planTrips([iv("brown", "2027-02-08", PVD), iv("bch", "2027-02-10", BOS, { continueFromPrevious: true }), iv("umass", "2027-02-11", WOR)], home);
    const drives = carlessDrives(plan.trips[0]);
    expect(drives.map((d) => d.leg.key)).toEqual(["brown>bch", "bch>umass"]);
    expect(drives[0]).toMatchObject({ pickup: plan.trips[0].legs[0].toAirport, dropoff: plan.trips[0].legs.at(-1)!.fromAirport });
    expect(carRentalUrl(drives[0])).toMatch(/^https:\/\/www\.kayak\.com\/cars\//);
  });
});

describe("following the flights they picked", () => {
  it("keeps two interviews on one trip when they've picked a flight between them, even if the times look like they overlap", () => {
    const ivs = [iv("stanford", "2027-02-27", STANFORD, { events: [day("2027-02-27", { endTime: "18:00" })] }), iv("columbia", "2027-02-27", COLUMBIA, { events: [day("2027-02-27", { startTime: "17:00", endTime: "20:00" })] })];
    expect(planTrips(ivs, home).conflicts).toHaveLength(1);
    const plan = planTrips(ivs, home, new Set(["stanford>columbia"]));
    expect(plan.conflicts).toEqual([]);
    expect(plan.trips).toHaveLength(1);
    expect(plan.trips[0].legs.map((l) => l.key)).toContain("stanford>columbia");
  });
  it("keeps them on one trip across free days too, unless they chose to go home", () => {
    const ivs = [iv("stanford", "2027-02-25", STANFORD), iv("columbia", "2027-02-28", COLUMBIA)];
    expect(planTrips(ivs, home).trips).toHaveLength(2);
    expect(planTrips(ivs, home, new Set(["stanford>columbia"])).trips).toHaveLength(1);
    expect(planTrips([ivs[0], { ...ivs[1], continueFromPrevious: false }], home, new Set(["stanford>columbia"])).trips).toHaveLength(2);
  });
});

describe("flights saved under a leg the plan no longer has", () => {
  const plan = planTrips([iv("stanford", "2027-02-27", STANFORD), iv("columbia", "2027-02-28", COLUMBIA)], home);
  const legs = plan.trips.flatMap((t) => t.legs);
  const redeye = { from: "SFO", to: "EWR", departLocal: "2027-02-27T22:00", arriveLocal: "2027-02-28T06:30", segments: [{ flightNumber: "AA100" }] };
  it("recognises the same flight already on the plan as a duplicate", () => {
    const picked = new Map([["stanford>columbia", { offer: redeye }]]);
    expect(placeStrayFlight(redeye, legs, picked)).toMatchObject({ kind: "duplicate", leg: { key: "stanford>columbia" } });
    const issues = pickIssues(plan, { flights: new Map([["stanford>home", { status: "booked", offer: redeye }], ["stanford>columbia", { status: "tentative", offer: redeye }]]), hotels: new Map(), stays: [] });
    expect(issues.filter((i) => i.kind === "orphan-pick")).toEqual([]);
  });
  it("finds the leg it belongs to when nothing's picked there, nearby airports included", () => {
    expect(placeStrayFlight(redeye, legs, new Map())).toMatchObject({ kind: "fits", leg: { key: "stanford>columbia" } });
    expect(placeStrayFlight({ ...redeye, to: "MIA" }, legs, new Map())).toBeNull();
  });
});

describe("flying home before an interview near home", () => {
  it("flies home the evening of the away interview when one near home is the next morning", () => {
    const UTAH = { lat: 40.7608, lng: -111.891 };
    const plan = planTrips(
      [
        iv("utah", "2027-03-12", UTAH, { events: [day("2027-03-12", { endTime: "15:00" }), day("2027-03-12", { kind: "social", startTime: "18:00", endTime: "21:00" })] }),
        iv("hoag", "2027-03-13", HOAG),
      ],
      home,
    );
    const back = plan.trips[0].legs.at(-1)!;
    expect(back).toMatchObject({ date: "2027-03-12", earliestDepart: "2027-03-12T17:00", homeFor: "hoag" });
    expect(back.mustArrive! < "2027-03-13T07:00").toBe(true);
    // Skipping the reception is flagged; a flight on the 13th lands too late.
    expect(missedOptional({ departLocal: "2027-03-12T19:00", arriveLocal: "2027-03-12T20:00" }, back)).toHaveLength(1);
    expect(pickProblem({ departLocal: "2027-03-13T08:00", arriveLocal: "2027-03-13T09:00" }, back)).toMatchObject({ kind: "late" });
  });
});

describe("arrival deadlines (land 75 minutes before the interview)", () => {
  const CHI = { lat: 41.8781, lng: -87.6298 };
  it("a free day between stops flies the next day, not a forced red-eye", () => {
    const plan = planTrips([iv("stan", "2027-02-01", STANFORD), iv("col", "2027-02-03", COLUMBIA, { continueFromPrevious: true })], home);
    const leg = plan.trips[0].legs.find((l) => l.key === "stan>col")!;
    expect(leg.date).toBe("2027-02-02");
    expect(windowTooShort(leg)).toBe(false);
  });
  it("a stop with only an untimed tour aims for 3 pm that day", () => {
    const plan = planTrips([iv("chi", "2027-02-19", CHI, { events: [day("2027-02-19", { kind: "tour", startTime: null, endTime: null })] })], home);
    const leg = plan.trips[0].legs[0];
    expect(leg).toMatchObject({ date: "2027-02-19", latestArrive: "2027-02-19T15:00", mustArrive: "2027-02-19T15:00" });
    expect(windowTooShort(leg)).toBe(false);
  });
  it("ranks a red-eye that makes it on price, like any other flight", () => {
    const [leg] = planTrips([iv("bos", "2027-02-19", BOS)], home).trips[0].legs;
    const o = (price: number, dep: string, arr: string) => ({ price, durationMin: 330, stops: 0, airline: "DL", departLocal: dep, arriveLocal: arr });
    const ranked = rankOffers([o(320, "2027-02-18T08:00", "2027-02-18T16:30"), o(290, "2027-02-18T22:00", "2027-02-19T05:40")], leg);
    expect(ranked.map((r) => r.price)).toEqual([290, 320]);
    expect(ranked.every((r) => r.fits)).toBe(true);
  });
  it("a dinner-only stop makes the dinner the deadline, not an optional flag", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-19", { kind: "social", startTime: "19:00", endTime: "21:00" })] })], home);
    expect(plan.trips[0].legs[0]).toMatchObject({ mustArrive: "2027-02-19T17:45", optionalTo: [] });
  });
  it("flags leaving before a dinner that evening, not one already over", () => {
    const plan = planTrips(
      [iv("bos", "2027-02-19", BOS, { events: [day("2027-02-18", { kind: "social", startTime: "18:00", endTime: "20:00" }), day("2027-02-19", { endTime: "13:00" }), day("2027-02-19", { kind: "social", startTime: "18:00", endTime: "20:00" })] })],
      home,
    );
    const back = plan.trips[0].legs.at(-1)!;
    expect(missedOptional({ departLocal: "2027-02-19T17:00", arriveLocal: "2027-02-19T21:00" }, back).map((e) => e.start)).toEqual(["2027-02-19T18:00"]);
    expect(missedOptional({ departLocal: "2027-02-19T22:30", arriveLocal: "2027-02-20T02:00" }, back)).toEqual([]);
  });
  it("an untimed dinner the same day doesn't push the deadline past a 7 am interview", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-19"), day("2027-02-19", { kind: "social", startTime: null, endTime: null })] })], home);
    expect(plan.trips[0].legs[0]).toMatchObject({ mustArrive: "2027-02-19T05:45", latestArrive: "2027-02-18T23:59" });
  });
  it("a lunch the day before doesn't move the target or drop the hotel night", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-18", { kind: "social", startTime: "12:00", endTime: "13:30" }), day("2027-02-19")] })], home);
    const leg = plan.trips[0].legs[0];
    expect(leg).toMatchObject({ date: "2027-02-18", latestArrive: "2027-02-18T23:59", mustArrive: "2027-02-19T05:45" });
    expect(windowTooShort(leg)).toBe(false);
    expect(findIssues(plan, new Map()).filter((i) => i.kind === "too-tight")).toEqual([]);
  });
  it("flies the next morning when nothing lands that night and the next interview starts later", () => {
    const plan = planTrips(
      [iv("chi", "2027-02-18", CHI, { events: [day("2027-02-18", { endTime: "19:00" })] }), iv("bos", "2027-02-19", BOS, { continueFromPrevious: true, events: [day("2027-02-19", { startTime: "13:00" })] })],
      home,
    );
    const leg = plan.trips[0].legs.find((l) => l.key === "chi>bos")!;
    expect(leg).toMatchObject({ date: "2027-02-19", earliestDepart: "2027-02-19T06:00", mustArrive: "2027-02-19T11:45" });
    expect(windowTooShort(leg)).toBe(false);
  });
  it("an untimed interview after a morning tour still blocks leaving until the afternoon", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-19", { startTime: null, endTime: null }), day("2027-02-19", { kind: "tour", startTime: "08:00", endTime: "09:00" })] })], home);
    expect(plan.trips[0].legs.at(-1)!.earliestDepart).toBe("2027-02-19T18:00");
  });
  it("an untimed dinner after the interview can be skipped or stayed for", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-19"), day("2027-02-19", { kind: "social", startTime: null, endTime: null })] })], home);
    const stop = plan.trips[0].stops[0];
    expect(stop).toMatchObject({ freeFrom: "2027-02-19T23:00", freeFromSkippingSocial: "2027-02-19T18:00" });
  });
  it("a tour the day before is optional: only the interview is a deadline", () => {
    const plan = planTrips([iv("bos", "2027-02-19", BOS, { events: [day("2027-02-18", { kind: "tour", startTime: "14:00", endTime: "16:00" }), day("2027-02-19")] })], home);
    const leg = plan.trips[0].legs[0];
    expect(leg).toMatchObject({ latestArrive: "2027-02-18T23:59", mustArrive: "2027-02-19T05:45" });
    expect(missedOptional({ departLocal: "2027-02-18T12:00", arriveLocal: "2027-02-18T20:30" }, leg)).toHaveLength(1);
    expect(missedOptional({ departLocal: "2027-02-18T06:00", arriveLocal: "2027-02-18T12:30" }, leg)).toEqual([]);
  });
  it("a morning second look on its own aims for the night before", () => {
    const plan = planTrips([iv("bos", "2027-02-22", BOS, { events: [day("2027-02-22", { kind: "second_look", startTime: "09:00", endTime: "12:00" })] })], home);
    expect(plan.trips[0].legs[0]).toMatchObject({ date: "2027-02-21", mustArrive: "2027-02-22T07:45" });
  });
  it("an optional event clashing with another interview isn't an overlap", () => {
    const PHL = { lat: 39.9496, lng: -75.1932 };
    const plan = planTrips(
      [iv("bos", "2027-02-22", BOS, { events: [day("2027-02-22", { endTime: "12:00" }), day("2027-02-24", { kind: "second_look", startTime: null, endTime: null })] }), iv("phl", "2027-02-24", PHL, { events: [day("2027-02-24", { startTime: "10:00" })] })],
      home,
    );
    expect(plan.conflicts).toEqual([]);
  });
});
