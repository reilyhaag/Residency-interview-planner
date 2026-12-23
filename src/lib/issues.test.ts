import { describe, expect, it } from "vitest";
import { planTrips, type PlannerInterview } from "./itinerary";
import { findIssues } from "./issues";

const iv = (id: string, date: string, loc: { lat: number | null; lng: number | null }): PlannerInterview => ({
  id,
  programName: id,
  city: "",
  state: "",
  status: "scheduled",
  ...loc,
  events: [{ kind: "interview", date, startTime: "07:00", endTime: "16:00", inPerson: true }],
});
const home = { airport: "LAX", lat: 34.0663, lng: -118.4455, maxDriveHours: 4 };

describe("findIssues", () => {
  const plan = planTrips(
    [
      iv("stanford", "2027-02-27", { lat: 37.4331, lng: -122.1752 }),
      iv("columbia", "2027-02-28", { lat: 40.8406, lng: -73.942 }),
      iv("brown", "2027-02-08", { lat: 41.8113, lng: -71.4085 }),
      iv("harvard", "2027-02-10", { lat: 42.3632, lng: -71.0686 }),
      iv("hoag", "2027-02-26", { lat: null, lng: null }),
    ],
    home,
  );
  const issues = findIssues(plan, new Map(["stanford", "columbia", "brown", "harvard", "hoag"].map((x) => [x, x])));
  it("doesn't flag a next-day cross-country hop that a red-eye still makes", () => {
    expect(issues.find((i) => i.title === "stanford → columbia")).toBeUndefined();
  });
  it("suggests staying out over a short gap between nearby interviews", () => {
    expect(issues.find((i) => i.kind === "gap")).toMatchObject({ title: "brown → harvard", interviewId: "harvard" });
  });
  it("asks for a location when an interview can't be placed", () => {
    expect(issues.find((i) => i.kind === "no-location")).toMatchObject({ title: "hoag", href: "/interviews/hoag" });
  });
});

describe("booking problems", () => {
  const plan = planTrips([iv("duke", "2027-02-05", { lat: 36.0014, lng: -78.9382 })], home);
  const stay = { key: "duke@2027-02-04", interviewId: "duke", checkIn: "2027-02-04", checkOut: "2027-02-05", nights: 1, location: null, tripIndex: 0 };
  const hotel = (problem: string | null) => ({ status: "tentative", checkIn: "2027-02-04", checkOut: "2027-02-05", problem, hotel: { name: "Millennium Hotel Durham" } });

  it("lists a flagged hotel first, with their note and a link to the stay", () => {
    const issues = findIssues(plan, new Map(), { flights: new Map(), hotels: new Map([[stay.key, hotel("Payment failed with two cards")]]), stays: [stay] });
    expect(issues[0]).toMatchObject({ kind: "booking-problem", detail: "Payment failed with two cards", href: `/trips/stay?key=${encodeURIComponent(stay.key)}` });
    expect(issues[0].title).toContain("Millennium Hotel Durham");
  });

  it("drops it once it's marked sorted", () => {
    const issues = findIssues(plan, new Map(), { flights: new Map(), hotels: new Map([[stay.key, hotel(null)]]), stays: [stay] });
    expect(issues.some((i) => i.kind === "booking-problem")).toBe(false);
  });
});
