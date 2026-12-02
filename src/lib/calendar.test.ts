import { describe, expect, it } from "vitest";
import { toIcs } from "./calendar";

describe("toIcs", () => {
  const ics = toIcs(
    [
      { kind: "event", uid: "e1", title: "HSS: Interview day", date: "2027-01-07", startTime: "07:00", endTime: "16:00", state: "NY", location: "535 E 70th St, New York, NY" },
      { kind: "event", uid: "e2", title: "Duke: Tour", date: "2027-02-05", state: "NC" },
      { kind: "flight", uid: "f1", title: "DL 1234 LAX→JFK", from: "LAX", to: "JFK", departLocal: "2027-01-06T08:00", arriveLocal: "2027-01-06T16:30" },
      { kind: "hotel", uid: "h1", title: "Hyatt; near HSS", checkIn: "2027-01-06", checkOut: "2027-01-08" },
    ],
    new Date("2026-12-02T00:00:00Z"),
  );
  it("writes events in their place's time zone", () => {
    expect(ics).toContain("DTSTART;TZID=America/New_York:20270107T070000");
    expect(ics).toContain("DTEND;TZID=America/New_York:20270107T160000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270205\r\nDTEND;VALUE=DATE:20270206");
  });
  it("puts each end of a flight in its airport's zone, and hotels as all-day spans", () => {
    expect(ics).toContain("DTSTART;TZID=America/Los_Angeles:20270106T080000");
    expect(ics).toContain("DTEND;TZID=America/New_York:20270106T163000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270106\r\nDTEND;VALUE=DATE:20270108");
  });
  it("escapes text and uses CRLF", () => {
    expect(ics).toContain("SUMMARY:Hyatt\\; near HSS");
    expect(ics).toContain("LOCATION:535 E 70th St\\, New York\\, NY");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});
