import { describe, expect, it } from "vitest";
import { planTrips, type PlannerInterview } from "./itinerary";
import { staysFor } from "./stays";

const iv = (id: string, date: string, loc: { lat: number; lng: number }, extra: PlannerInterview["events"] = []): PlannerInterview => ({
  id,
  programName: id,
  city: "",
  state: "",
  status: "scheduled",
  ...loc,
  events: [{ kind: "interview", date, startTime: "07:00", endTime: "16:00", inPerson: true }, ...extra],
});
const home = { airport: "LAX", lat: 34.0663, lng: -118.4455, maxDriveHours: 4 };
const BOS = { lat: 42.3632, lng: -71.0686 };
const WOR = { lat: 42.2771, lng: -71.7611 };
const STANFORD = { lat: 37.4331, lng: -122.1752 };
const COLUMBIA = { lat: 40.8406, lng: -73.942 };

describe("staysFor", () => {
  it("follows the picked flights: a red-eye in and a flight home the next morning", () => {
    const [trip] = planTrips([iv("bu", "2027-01-11", BOS)], home).trips;
    const [out, back] = trip.legs;
    const picks = new Map([
      [out.key, { offer: { departLocal: "2027-01-10T22:00", arriveLocal: "2027-01-11T06:30" } }],
      [back.key, { offer: { departLocal: "2027-01-12T09:00", arriveLocal: "2027-01-12T12:30" } }],
    ]);
    // Keyed by the planned check-in, so a hotel already picked stays attached.
    expect(staysFor(trip, picks)).toEqual([expect.objectContaining({ key: "bu@2027-01-10", checkIn: "2027-01-11", checkOut: "2027-01-12", nights: 1 })]);
  });
  it("books the night before the interview, checking out the day you fly home", () => {
    const [trip] = planTrips([iv("bu", "2027-02-19", BOS)], home).trips;
    expect(staysFor(trip)).toEqual([expect.objectContaining({ key: "bu@2027-02-18", checkIn: "2027-02-18", checkOut: "2027-02-19", nights: 1 })]);
  });
  it("covers each stop on a multi-stop trip", () => {
    const [trip] = planTrips([iv("harvard", "2027-02-10", BOS), iv("umass", "2027-02-11", WOR)], home).trips;
    expect(staysFor(trip).map((s) => [s.interviewId, s.checkIn, s.nights])).toEqual([
      ["harvard", "2027-02-09", 1],
      ["umass", "2027-02-10", 1],
    ]);
  });
  it("skips stops you leave the same day (a red-eye onward)", () => {
    const [trip] = planTrips([iv("stanford", "2027-02-27", STANFORD), iv("columbia", "2027-02-28", COLUMBIA)], home).trips;
    const stays = staysFor(trip);
    expect(stays.map((s) => s.interviewId)).toEqual(["stanford"]);
    expect(stays[0]).toMatchObject({ checkIn: "2027-02-26", checkOut: "2027-02-27" });
  });
  it("counts the extra night for an evening dinner the day before", () => {
    const [trip] = planTrips([iv("hss", "2027-01-07", COLUMBIA, [{ kind: "social", date: "2027-01-06", startTime: "18:00", endTime: null, inPerson: true }])], home).trips;
    expect(staysFor(trip)[0]).toMatchObject({ checkIn: "2027-01-06", nights: 1 });
  });
});
