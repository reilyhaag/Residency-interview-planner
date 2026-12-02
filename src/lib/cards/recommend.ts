// Scores travel cards against the season's flights. Pure, so it is tested and can run anywhere.
import { CARDS, CLUB_AIRLINE, LOUNGES, NETWORK_LABEL, type Card, type LoungeNetwork } from "./catalog";

/** One flight in the season: a picked offer, or an unpicked leg with an estimated fare and no airline yet. */
export type SeasonFlight = {
  legKey: string;
  date: string;
  price: number;
  airline: string | null; // null when not picked yet
  /** Airports they'll wait in: the origin and any connections. */
  departures: string[];
  picked: boolean;
};

export type Prefs = {
  checkedBags: number; // per flight
  loungeVisitValue: number; // dollars
  maxAnnualFee: number;
  ownedCards: string[];
  pointValues?: Record<string, number>; // card id -> cents per point
  bagFee?: number; // dollars per checked bag, per flight
  /** Hotel spend this season (picked hotels, plus typical rates for the rest). */
  hotelSpend?: number;
  /** Count the welcome bonus in the first-year value (default true). */
  countWelcomeBonus?: boolean;
};

export type LoungeVisit = { airport: string; date: string; network: LoungeNetwork; label: string };

export type CardScore = {
  card: Card;
  owned: boolean;
  overBudget: boolean;
  points: number;
  /** Of those points, the ones earned on hotels. */
  hotelPoints: number;
  pointsValue: number;
  /** The welcome bonus in dollars (points at the card's value, plus any statement credit). */
  bonusValue: number;
  creditsValue: number;
  bagSavings: number;
  loungeVisits: LoungeVisit[];
  loungeValue: number;
  fee: number;
  /** First-year value: everything above, welcome bonus included, minus the first year's fee. */
  net: number;
  /** A normal year after that: no welcome bonus, the full annual fee. */
  ongoingNet: number;
  reasons: string[];
};

const DEFAULT_BAG_FEE = 40;

export function scoreCard(card: Card, flights: SeasonFlight[], prefs: Prefs): CardScore {
  const cpp = prefs.pointValues?.[card.id] ?? card.pointValue;
  const bagFee = prefs.bagFee ?? DEFAULT_BAG_FEE;
  let points = 0;
  let bagSavings = 0;
  const visits: LoungeVisit[] = [];
  const airfare = flights.reduce((n, f) => n + f.price, 0);

  for (const f of flights) {
    const onAirline = !!card.airline && f.airline === card.airline;
    points += f.price * (onAirline ? (card.airlineRate ?? card.airfareRate) : card.airfareRate);
    if (card.freeBag && onAirline) bagSavings += prefs.checkedBags * bagFee;
    // One lounge visit per airport per flight, the best network the card opens there.
    for (const airport of f.departures) {
      const network = card.lounges.find((n) => {
        if (!LOUNGES[n].includes(airport)) return false;
        const club = CLUB_AIRLINE[n];
        return !club || f.airline === club; // airline clubs need a ticket on that airline
      });
      if (network) visits.push({ airport, date: f.date, network, label: NETWORK_LABEL[network] });
    }
  }

  // Hotels earn too: booked direct at the card's hotel rate (1x when it has none).
  const hotelSpend = prefs.hotelSpend ?? 0;
  const hotelPoints = Math.round(hotelSpend * (card.hotelRate ?? 1));
  points += hotelPoints;

  const pointsValue = Math.round((points * cpp) / 100);
  const bonus = prefs.countWelcomeBonus === false ? undefined : card.welcomeBonus;
  const bonusValue = bonus ? Math.round((bonus.points * cpp) / 100 + (bonus.cash ?? 0)) : 0;
  const travelCredit = Math.min(card.travelCredit ?? 0, airfare + hotelSpend);
  // Airline-fee credits only cover fees, like bags: they're worth what they'd actually pay for.
  const feeCredit = Math.min(card.airlineFeeCredit ?? 0, Math.max(0, prefs.checkedBags * bagFee * flights.length - bagSavings));
  const creditsValue = Math.round(travelCredit + feeCredit);
  const loungeValue = visits.length * prefs.loungeVisitValue;
  const fee = card.firstYearFee ?? card.annualFee;
  const net = pointsValue + bonusValue + creditsValue + bagSavings + loungeValue - fee;
  const ongoingNet = pointsValue + creditsValue + bagSavings + loungeValue - card.annualFee;
  const seasonSpend = airfare + hotelSpend;

  const reasons: string[] = [];
  if (card.airline) {
    const n = flights.filter((f) => f.airline === card.airline).length;
    reasons.push(n ? `${n} of your flights are on this airline` : "None of your picked flights are on this airline yet");
  }
  if (visits.length) {
    const byAirport = new Map<string, number>();
    for (const v of visits) byAirport.set(`${v.label} ${v.airport}`, (byAirport.get(`${v.label} ${v.airport}`) ?? 0) + 1);
    reasons.push(`Lounge visits: ${[...byAirport].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(", ")}`);
  }
  if (bonus) {
    const offer = `${bonus.points.toLocaleString()} ${card.airline ? "miles" : "points"}${bonus.cash ? ` + $${bonus.cash}` : ""} after $${bonus.spend.toLocaleString()} in ${bonus.months} months`;
    reasons.push(
      seasonSpend >= bonus.spend
        ? `Welcome bonus: ${offer} (your season's travel alone covers the spend)`
        : `Welcome bonus: ${offer}; your season's travel is ~$${Math.round(seasonSpend).toLocaleString()}, so you'd need other spending on it too`,
    );
    if (bonus.extra) reasons.push(`Also in the offer: ${bonus.extra}`);
    if (bonus.endsOn) reasons.push(`Offer ends ${bonus.endsOn}`);
  }
  if (card.hotelRate && card.hotelRate > 1 && hotelSpend) reasons.push(`${card.hotelRate}x on hotels: ${hotelPoints.toLocaleString()} points on your hotel nights`);
  if (card.portalAirfareRate) reasons.push(`${card.portalAirfareRate}x if you book flights through ${card.issuer}'s travel site`);
  if (card.priorityPass) reasons.push("Priority Pass lounges too (coverage varies by airport)");
  if (card.firstYearFee === 0) reasons.push(`No fee the first year, then $${card.annualFee}`);

  return {
    card,
    owned: prefs.ownedCards.includes(card.id),
    overBudget: card.annualFee > prefs.maxAnnualFee,
    points: Math.round(points),
    hotelPoints,
    pointsValue,
    bonusValue,
    creditsValue,
    bagSavings,
    loungeVisits: visits,
    loungeValue,
    fee,
    net,
    ongoingNet,
    reasons,
  };
}

/** Every card scored, best net value first. Cards they own or that cost more than they'd pay come last. */
export function recommendCards(flights: SeasonFlight[], prefs: Prefs, cards: Card[] = CARDS): CardScore[] {
  return cards
    .map((c) => scoreCard(c, flights, prefs))
    .sort((a, b) => Number(a.owned || a.overBudget) - Number(b.owned || b.overBudget) || b.net - a.net);
}

/** The card with the most lounge visits worth its fee, if it isn't already the top pick. */
export function bestForLounges(scores: CardScore[]): CardScore | undefined {
  return [...scores].filter((s) => !s.owned && !s.overBudget && s.loungeVisits.length).sort((a, b) => b.loungeVisits.length - a.loungeVisits.length)[0];
}
