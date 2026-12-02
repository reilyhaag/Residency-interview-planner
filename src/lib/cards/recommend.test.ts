import { describe, expect, it } from "vitest";
import { cardById, LOUNGE_SITES, reachable } from "./catalog";
import { bestAboveLimit, loungeMap, recommendCards, scoreCard, type SeasonFlight } from "./recommend";

const f = (airline: string | null, price: number, departures: string[], date = "2027-02-01"): SeasonFlight => ({ legKey: departures.join(">"), date, price, airline, departures, picked: !!airline });
const prefs = { checkedBags: 0, loungeVisitValue: 40, maxAnnualFee: 1000, ownedCards: [] };
const site = (network: string, airport: string) => LOUNGE_SITES.find((x) => x.network === network && x.airport === airport)!;

describe("lounge access by terminal", () => {
  it("knows which airlines reach a lounge", () => {
    expect(reachable(site("centurion", "JFK"), "DL")).toBe(true); // Terminal 4
    expect(reachable(site("centurion", "JFK"), "UA")).toBe(false);
    expect(reachable(site("centurion", "LAX"), "WN")).toBe(false); // Terminal 1
    expect(reachable(site("centurion", "LAX"), "UA")).toBe(true);
    expect(reachable(site("sapphire", "BOS"), "DL")).toBe(false); // Terminal A
    expect(reachable(site("centurion", "LGA"), "DL")).toBe(false); // Delta is in Terminal C
    expect(reachable(site("priority_pass", "ORD"), "UA")).toBe(false); // Terminal 5 only
  });
});

describe("scoreCard", () => {
  it("adds the welcome offer, points, credits and weighted lounges, minus the fee", () => {
    const s = scoreCard(cardById("venture_x")!, [f("DL", 400, ["LAX"]), f("DL", 400, ["JFK"])], prefs);
    expect(s.points).toBe(1600); // 2x on $800
    expect(s.pointsValue).toBe(24); // 1.5 cents
    expect(s.welcomeValue).toBe(1125); // 75,000 at 1.5 cents
    expect(s.creditsValue).toBe(300);
    // Priority Pass at LAX (half a visit), the Capital One lounge in JFK Terminal 4 on Delta (a full one).
    expect(s.loungeVisits.map((v) => `${v.airport}:${v.network}`)).toEqual(["LAX:priority_pass", "JFK:capital_one"]);
    expect(s.loungeValue).toBe(60);
    expect(s.net).toBe(24 + 1125 + 300 + 60 - 395);
  });

  it("uses the welcome offer they were shown, and none for a card they have", () => {
    const plat = cardById("amex_platinum")!;
    expect(scoreCard(plat, [], { ...prefs, welcomeOffers: { amex_platinum: 175000 } }).welcomeValue).toBe(2625);
    expect(scoreCard(plat, [], { ...prefs, ownedCards: ["amex_platinum"] }).welcomeValue).toBe(0);
  });

  it("only counts airline clubs when flying that airline, and only up to the yearly cap", () => {
    const plat = cardById("amex_platinum")!;
    expect(scoreCard(plat, [f("DL", 300, ["DTW"])], prefs).loungeVisits.map((v) => v.network)).toEqual(["delta_sky_club"]);
    expect(scoreCard(plat, [f("UA", 300, ["DTW"])], prefs).loungeVisits.map((v) => v.network)).toEqual(["priority_pass"]);
    const twelve = Array.from({ length: 12 }, (_, i) => f("DL", 200, ["DTW"], `2027-01-${String(i + 10)}`));
    const visits = scoreCard(plat, twelve, prefs).loungeVisits;
    expect(visits.filter((v) => v.network === "delta_sky_club")).toHaveLength(10);
    expect(visits.filter((v) => v.network === "priority_pass")).toHaveLength(2);
  });

  it("assumes an airline that reaches the lounge for flights not picked yet, and says which", () => {
    const plat = cardById("amex_platinum")!;
    const anyAirline = scoreCard(plat, [f(null, 300, ["JFK"])], prefs).loungeVisits[0];
    expect(anyAirline).toMatchObject({ network: "centurion", reach: "Delta only" });
    // Not flying Delta: JFK's Centurion is out of reach, and so is the Sky Club; Priority Pass is left.
    const noDelta = scoreCard(plat, [f(null, 300, ["JFK"])], { ...prefs, airlineOptions: ["UA", "WN"] }).loungeVisits[0];
    expect(noDelta.network).toBe("priority_pass");
  });

  it("values guests by each card's guest rules", () => {
    const flights = [f("UA", 300, ["BOS"])];
    expect(scoreCard(cardById("chase_sapphire_reserve")!, flights, { ...prefs, loungeGuests: 1 }).guestValue).toBe(40); // free
    expect(scoreCard(cardById("amex_platinum")!, flights, { ...prefs, loungeGuests: 1 }).guestValue).toBe(0); // $50 a guest
  });

  it("counts monthly rideshare credit only in the months they fly", () => {
    const plat = cardById("amex_platinum")!;
    const s = scoreCard(plat, [f("DL", 300, ["ABQ"], "2027-01-05"), f("DL", 300, ["ABQ"], "2027-01-20"), f("DL", 300, ["ABQ"], "2026-12-10")], prefs);
    expect(s.creditsValue).toBe(15 + 35); // January, plus December's extra
  });

  it("values free bags only on the card's airline and only when checking a bag", () => {
    const explorer = cardById("united_explorer")!;
    const flights = [f("UA", 200, ["SFO"]), f("AA", 200, ["LAX"])];
    expect(scoreCard(explorer, flights, prefs).bagSavings).toBe(0);
    expect(scoreCard(explorer, flights, { ...prefs, checkedBags: 1 }).bagSavings).toBe(40);
    expect(scoreCard(explorer, flights, prefs).fee).toBe(0); // first year free
  });
});

describe("welcome offer and hotels", () => {
  const card = { ...cardById("chase_sapphire_preferred")!, annualFee: 95, firstYearFee: undefined, pointValue: 1.5, hotelRate: 3, welcomeBonus: { points: 60000, spend: 5000, months: 3 } };
  it("counts the offer in the first year only, and earns on hotels", () => {
    const s = scoreCard(card, [f("UA", 1000, ["SFO"])], { ...prefs, hotelSpend: 1000, seasonSpend: 2000 });
    expect(s.hotelPoints).toBe(3000);
    expect(s.welcomeValue).toBe(900); // 60,000 at 1.5 cents
    expect(s.net - s.ongoingNet).toBe(900);
    expect(s.reasons.some((r) => r.includes("covers about $2,000"))).toBe(true);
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

  // A season from LAX: every trip starts at LAX, home from each interview city. Not flying American or JetBlue.
  const season = (
    [
      ["2027-01-06", "LAX", 332], ["2027-01-08", "JFK", 332], ["2027-01-10", "LAX", 307], ["2027-01-12", "DTW", 307],
      ["2027-01-29", "LAX", 439], ["2027-01-31", "PIT", 439], ["2027-02-04", "LAX", 129], ["2027-02-06", "RDU", 184],
      ["2027-02-11", "BOS", 325], ["2027-02-18", "LAX", 265], ["2027-02-20", "BOS", 265], ["2027-02-23", "LAX", 107],
      ["2027-02-25", "SFO", 107], ["2027-02-26", "LAX", 58], ["2027-02-27", "SFO", 146], ["2027-03-01", "JFK", 171],
      ["2027-03-02", "LAX", 217], ["2027-03-04", "ABQ", 217], ["2027-03-11", "LAX", 341], ["2027-03-12", "SLC", 341],
      ["2027-03-14", "LAX", 620], ["2027-03-16", "MSN", 620], ["2027-03-21", "LAX", 443], ["2027-03-23", "ORD", 443],
    ] as const
  ).map(([date, airport, price]) => f(null, price, [airport], date));
  const lax = { ...prefs, airlineOptions: ["DL", "UA", "WN", "AS"] };

  it("gives the LAX flyer the most lounge value on the Platinum (Centurion at LAX)", () => {
    const byId = new Map(recommendCards(season, lax).map((s) => [s.card.id, s]));
    expect(byId.get("amex_platinum")!.loungeValue).toBeGreaterThan(byId.get("chase_sapphire_reserve")!.loungeValue);
    expect(byId.get("amex_platinum")!.loungeValue).toBeGreaterThan(byId.get("venture_x")!.loungeValue);
  });

  it("picks the Platinum with a big personalized offer, and the Sapphire Reserve when a guest comes along", () => {
    expect(recommendCards(season, { ...lax, welcomeOffers: { amex_platinum: 175000 } })[0].card.id).toBe("amex_platinum");
    expect(recommendCards(season, { ...lax, loungeGuests: 1 })[0].card.id).toBe("chase_sapphire_reserve");
  });

  it("points out a card above the fee limit that would come out ahead", () => {
    const ranked = recommendCards(season, { ...lax, maxAnnualFee: 700, welcomeOffers: { amex_platinum: 175000 } });
    expect(bestAboveLimit(ranked)?.card.id).toBe("amex_platinum");
  });
});

describe("loungeMap", () => {
  it("lists each airport they wait in with its lounges, busiest first", () => {
    const m = loungeMap([f(null, 100, ["LAX"]), f(null, 100, ["LAX"]), f(null, 100, ["MSN"])]);
    expect(m.map((a) => [a.airport, a.visits])).toEqual([["LAX", 2], ["MSN", 1]]);
    expect(m[0].sites.find((x) => x.network === "centurion")?.reach).toBe("any airline but Southwest");
    expect(m[1].sites).toHaveLength(0);
  });
});
