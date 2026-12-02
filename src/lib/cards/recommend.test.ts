import { describe, expect, it } from "vitest";
import { cardById } from "./catalog";
import { recommendCards, scoreCard, type SeasonFlight } from "./recommend";

const f = (airline: string | null, price: number, departures: string[]): SeasonFlight => ({ legKey: departures.join(">"), date: "2027-02-01", price, airline, departures, picked: !!airline });
const prefs = { checkedBags: 0, loungeVisitValue: 25, maxAnnualFee: 1000, ownedCards: [] };

describe("scoreCard", () => {
  it("adds points, credits and lounges, minus the fee", () => {
    const s = scoreCard(cardById("venture_x")!, [f("DL", 400, ["LAX"]), f("DL", 400, ["JFK"])], prefs);
    expect(s.points).toBe(1600); // 2x on $800
    expect(s.pointsValue).toBe(24); // 1.5 cents
    expect(s.creditsValue).toBe(300);
    expect(s.loungeVisits).toHaveLength(0); // no Capital One Lounge at LAX or JFK
    expect(s.net).toBe(24 + 300 - 395);
  });

  it("only counts airline clubs when flying that airline", () => {
    const plat = cardById("amex_platinum")!;
    const onDelta = scoreCard(plat, [f("DL", 300, ["BOS"])], prefs);
    const onUnited = scoreCard(plat, [f("UA", 300, ["BOS"])], prefs);
    expect(onDelta.loungeVisits.map((v) => v.network)).toEqual(["delta_sky_club"]);
    expect(onUnited.loungeVisits).toHaveLength(0);
    // Centurion has no airline rule.
    expect(scoreCard(plat, [f("UA", 300, ["LAX"])], prefs).loungeVisits.map((v) => v.network)).toEqual(["centurion"]);
  });

  it("values free bags only on the card's airline and only when checking a bag", () => {
    const explorer = cardById("united_explorer")!;
    const flights = [f("UA", 200, ["SFO"]), f("AA", 200, ["LAX"])];
    expect(scoreCard(explorer, flights, prefs).bagSavings).toBe(0);
    expect(scoreCard(explorer, flights, { ...prefs, checkedBags: 1 }).bagSavings).toBe(40);
    expect(scoreCard(explorer, flights, prefs).fee).toBe(0); // first year free
  });
});

describe("recommendCards", () => {
  it("puts owned and over-budget cards last", () => {
    const flights = [f("DL", 500, ["LAX"]), f(null, 300, ["LAX"])];
    const ranked = recommendCards(flights, { ...prefs, ownedCards: ["venture_x"], maxAnnualFee: 400 });
    const ids = ranked.map((s) => s.card.id);
    const firstExcluded = ranked.findIndex((s) => s.owned || s.overBudget);
    expect(ranked.slice(firstExcluded).every((s) => s.owned || s.overBudget)).toBe(true);
    expect(ids.indexOf("venture_x")).toBeGreaterThanOrEqual(firstExcluded);
    expect(ids.indexOf("amex_platinum")).toBeGreaterThanOrEqual(firstExcluded);
  });
});
