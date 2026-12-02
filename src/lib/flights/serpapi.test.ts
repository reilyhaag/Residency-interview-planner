import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { toOffer } = await import("./serpapi");

describe("SerpApi Google Flights results", () => {
  it("turn into offers with local times and airline codes", () => {
    const o = toOffer(
      {
        flights: [
          { departure_airport: { id: "SFO", time: "2027-02-27 22:35" }, arrival_airport: { id: "DEN", time: "2027-02-28 02:10" }, duration: 155, airline: "United", flight_number: "UA 1532" },
          { departure_airport: { id: "DEN", time: "2027-02-28 03:20" }, arrival_airport: { id: "EWR", time: "2027-02-28 08:50" }, duration: 210, airline: "United", flight_number: "UA 204" },
        ],
        layovers: [{ duration: 70, id: "DEN" }],
        total_duration: 435,
        price: 341,
      },
      "economy",
      0,
    )!;
    expect(o).toMatchObject({ provider: "google", airline: "UA", airlineName: "United", from: "SFO", to: "EWR", departLocal: "2027-02-27T22:35", arriveLocal: "2027-02-28T08:50", stops: 1, price: 341, durationMin: 435 });
    expect(o.segments.map((s) => s.flightNumber)).toEqual(["UA1532", "UA204"]);
  });
  it("skips options with no price", () => {
    expect(toOffer({ flights: [], total_duration: 0 }, "economy", 0)).toBeNull();
  });
});
