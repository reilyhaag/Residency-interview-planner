import { describe, expect, it } from "vitest";
import { offerRisk, riskCost } from "./risk";
import type { FlightOffer, FlightSegment } from "./types";

const seg = (from: string, to: string, dep: string, arr: string, extra: Partial<FlightSegment> = {}): FlightSegment => ({
  carrier: "DL",
  carrierName: "Delta",
  flightNumber: "DL1",
  from,
  to,
  departLocal: `2027-01-10T${dep}`,
  arriveLocal: `2027-01-10T${arr}`,
  durationMin: 120,
  ...extra,
});
const offer = (segments: FlightSegment[], airline = "DL"): FlightOffer => ({
  id: segments.map((s) => s.departLocal).join(),
  provider: "google",
  price: 200,
  currency: "USD",
  airline,
  airlineName: airline,
  from: segments[0].from,
  to: segments.at(-1)!.to,
  departLocal: segments[0].departLocal,
  arriveLocal: segments.at(-1)!.arriveLocal,
  durationMin: 120,
  stops: segments.length - 1,
  segments,
  cabin: "economy",
});

describe("flight risk", () => {
  const morning = offer([seg("SFO", "JFK", "07:00", "15:30")]);
  const evening = offer([seg("SFO", "JFK", "13:00", "21:30")]);
  const deadline = "2027-01-10T22:00";

  it("an early flight with later ones behind it rarely costs the interview", () => {
    const r = offerRisk(morning, [morning, evening], deadline);
    expect(r.backups).toBe(1);
    expect(r.missPct).toBeLessThan(offerRisk(evening, [morning, evening], deadline).missPct);
  });

  it("the last flight that makes it is flagged", () => {
    const r = offerRisk(evening, [morning, evening], deadline);
    expect(r.backups).toBe(0);
    expect(r.reasons.join()).toMatch(/nothing to rebook onto/);
  });

  it("tight connections and regional jets add risk", () => {
    const easy = offer([seg("SFO", "DFW", "06:00", "11:30"), seg("DFW", "JFK", "13:00", "17:30")]);
    const tight = offer([seg("SFO", "DFW", "06:00", "11:30"), seg("DFW", "JFK", "12:10", "16:40", { aircraft: "Embraer 175" })]);
    const a = offerRisk(easy, [], deadline);
    const b = offerRisk(tight, [], deadline);
    expect(b.disruptPct).toBeGreaterThan(a.disruptPct);
    expect(b.reasons.join()).toMatch(/40-minute connection/);
    expect(b.reasons.join()).toMatch(/Regional jet/);
  });

  it("going home there's no interview to miss", () => {
    const r = offerRisk(evening, [evening], null);
    expect(r.missPct).toBe(0);
    expect(r.disruptPct).toBeGreaterThan(0);
  });

  it("only the same airline from the same airport counts as a backup", () => {
    const other = offer([seg("SFO", "JFK", "14:00", "21:00")], "UA");
    const oak = offer([seg("OAK", "JFK", "14:00", "21:00")]);
    expect(offerRisk(morning, [morning, other, oak], deadline).backups).toBe(0);
  });

  it("risk costs dollars in the ranking", () => {
    expect(riskCost(offerRisk(evening, [evening], deadline))).toBeGreaterThan(riskCost(offerRisk(morning, [morning, evening], deadline)));
  });
});
