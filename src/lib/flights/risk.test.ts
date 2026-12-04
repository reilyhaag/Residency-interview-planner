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
  it("a nonstop's risk is about its airline's cancellation rate", () => {
    const r = offerRisk(offer([seg("SFO", "JFK", "07:00", "15:30")]));
    expect(r.disruptPct).toBeGreaterThan(0.5);
    expect(r.disruptPct).toBeLessThan(3);
    expect(r.highCancel).toBeNull();
  });

  it("tight connections and regional jets raise it", () => {
    const easy = offerRisk(offer([seg("SFO", "DFW", "06:00", "11:30"), seg("DFW", "JFK", "13:30", "17:30")]));
    const tight = offerRisk(offer([seg("SFO", "DFW", "06:00", "11:30"), seg("DFW", "JFK", "12:10", "16:40", { aircraft: "Embraer 175" })]));
    expect(tight.disruptPct).toBeGreaterThan(easy.disruptPct);
  });

  it("flags airlines that cancel unusually often, on any flight of the trip", () => {
    expect(offerRisk(offer([seg("BOS", "JFK", "07:00", "08:30", { carrier: "B6" })], "B6")).highCancel).toMatchObject({ airline: "B6" });
    expect(offerRisk(offer([seg("SFO", "DEN", "06:00", "09:30", { carrier: "UA" }), seg("DEN", "JFK", "11:00", "16:30", { carrier: "NK" })], "UA")).highCancel).toMatchObject({ airline: "NK" });
  });

  it("costs a little in the ranking", () => {
    const r = offerRisk(offer([seg("SFO", "JFK", "07:00", "15:30")]));
    expect(riskCost(r)).toBeGreaterThan(0);
    expect(riskCost(r)).toBeLessThan(10);
  });
});
