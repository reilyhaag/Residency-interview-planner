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
