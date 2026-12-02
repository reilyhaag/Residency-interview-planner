// Scores travel cards against the season's flights. Pure, so it is tested and can run anywhere.
import { CARDS, CLUB_AIRLINE, LOUNGE_SITES, NETWORK_LABEL, NETWORK_WEIGHT, reachable, reachNote, type Card, type LoungeNetwork, type LoungeSite } from "./catalog";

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
  /** Airlines they'd fly on flights not picked yet (preferred ones, else every major airline they don't avoid). */
  airlineOptions?: string[];
  /** People who'd come into lounges with them (0, 1 or 2). */
  loungeGuests?: number;
  /** Travel they'll put on the card this season (flights and hotels), against welcome-offer spending. */
  seasonSpend?: number;
  /** Welcome offers they've been shown (card id -> points), which replace the typical ones. */
  welcomeOffers?: Record<string, number>;
  /** Hotel spend this season (picked hotels, plus typical rates for the rest): earns at the card's hotel rate. */
  hotelSpend?: number;
};

export type LoungeVisit = {
  airport: string;
  date: string;
  network: LoungeNetwork;
  label: string;
  where?: string;
  /** For a flight not picked yet: which airlines reach this lounge ("Delta only", "any airline but Southwest"). */
  reach?: string;
  /** Share of a full visit's value (NETWORK_WEIGHT). */
  weight: number;
};

export type CardScore = {
  card: Card;
  owned: boolean;
  overBudget: boolean;
  points: number;
  /** Of those points, the ones earned on hotels. */
  hotelPoints: number;
  pointsValue: number;
  welcomeValue: number;
  creditsValue: number;
  bagSavings: number;
  loungeVisits: LoungeVisit[];
  /** Lounge visits counted at their network's weight (a Priority Pass visit is half a Centurion one). */
  loungeValue: number;
  welcomePoints: number;
  guestValue: number;
  fee: number;
  /** First year: welcome offer included, first year's fee. */
  net: number;
  /** A normal year after: no welcome offer, the full annual fee. */
  ongoingNet: number;
  reasons: string[];
};

const DEFAULT_BAG_FEE = 40;
/** A rideshare between an airport and a hospital or hotel. */
const RIDE = 30;
/** Major US airlines assumed possible for flights not picked yet, when no preference is set. */
export const MAJOR_AIRLINES = ["DL", "UA", "AA", "WN", "AS", "B6"];

const sitesAt = (airport: string, network: LoungeNetwork) => LOUNGE_SITES.filter((x) => x.airport === airport && x.network === network);

export function scoreCard(card: Card, flights: SeasonFlight[], prefs: Prefs): CardScore {
  const cpp = prefs.pointValues?.[card.id] ?? card.pointValue;
  const bagFee = prefs.bagFee ?? DEFAULT_BAG_FEE;
  const owned = prefs.ownedCards.includes(card.id);
  const options = prefs.airlineOptions?.length ? prefs.airlineOptions : MAJOR_AIRLINES;
  let points = 0;
  let bagSavings = 0;
  const visits: LoungeVisit[] = [];
  const clubVisits = new Map<LoungeNetwork, number>();
  const airfare = flights.reduce((n, f) => n + f.price, 0);

  for (const f of [...flights].sort((a, b) => a.date.localeCompare(b.date))) {
    const onAirline = !!card.airline && f.airline === card.airline;
    points += f.price * (onAirline ? (card.airlineRate ?? card.airfareRate) : card.airfareRate);
    if (card.freeBag && onAirline) bagSavings += prefs.checkedBags * bagFee;
    // One lounge visit per airport per flight: the first network the card opens there that this flight can reach.
    // Picked flights use their airline; unpicked ones any airline they'd consider.
    const airlines = f.airline ? [f.airline] : options;
    for (const airport of f.departures) {
      let found: { site: LoungeSite; airline: string } | undefined;
      for (const network of card.lounges) {
        const cap = card.clubVisitCap?.[network];
        if (cap != null && (clubVisits.get(network) ?? 0) >= cap) continue;
        for (const s of sitesAt(airport, network)) {
          const a = airlines.find((x) => reachable(s, x));
          if (a) {
            found = { site: s, airline: a };
            break;
          }
        }
        if (found) break;
      }
      if (!found) continue;
      const { site } = found;
      if (CLUB_AIRLINE[site.network]) clubVisits.set(site.network, (clubVisits.get(site.network) ?? 0) + 1);
      const constrained = !f.airline && (CLUB_AIRLINE[site.network] || site.only || site.except);
      visits.push({ airport, date: f.date, network: site.network, label: NETWORK_LABEL[site.network], where: site.where, reach: constrained ? reachNote(site) : undefined, weight: NETWORK_WEIGHT[site.network] });
    }
  }

  // Hotels earn too: booked direct at the card's hotel rate (1x when it has none).
  const hotelSpend = prefs.hotelSpend ?? 0;
  const hotelPoints = Math.round(hotelSpend * (card.hotelRate ?? 1));
  points += hotelPoints;

  const pointsValue = Math.round((points * cpp) / 100);
  const shown = prefs.welcomeOffers?.[card.id];
  const welcomePoints = owned ? 0 : (shown ?? card.welcomeBonus?.points ?? 0);
  const welcomeValue = Math.round((welcomePoints * cpp) / 100);
  const travelCredit = Math.min(card.travelCredit ?? 0, airfare);
  // Airline-fee credits only cover fees, like bags: they're worth what they'd actually pay for.
  const feeCredit = Math.min(card.airlineFeeCredit ?? 0, Math.max(0, prefs.checkedBags * bagFee * flights.length - bagSavings));
  // Rideshare credits: monthly, so only the months they fly count, up to a ride each way per flight.
  let rideCredit = 0;
  if (card.rideshareMonthly) {
    const byMonth = new Map<string, number>();
    for (const f of flights) byMonth.set(f.date.slice(0, 7), (byMonth.get(f.date.slice(0, 7)) ?? 0) + 1);
    for (const [month, n] of byMonth) rideCredit += Math.min(card.rideshareMonthly + (month.endsWith("-12") ? (card.rideshareDecemberExtra ?? 0) : 0), n * 2 * RIDE);
  }
  const creditsValue = Math.round(travelCredit + feeCredit + rideCredit);
  const loungeValue = Math.round(visits.reduce((n, v) => n + v.weight, 0) * prefs.loungeVisitValue);
  const guests = prefs.loungeGuests ?? 0;
  const guestFee = card.guestFee;
  const guestValue = guests && guestFee != null ? Math.round(visits.reduce((n, v) => n + guests * Math.max(0, v.weight * prefs.loungeVisitValue - guestFee), 0)) : 0;
  const fee = card.firstYearFee ?? card.annualFee;
  const net = pointsValue + welcomeValue + creditsValue + bagSavings + loungeValue + guestValue - fee;
  const ongoingNet = net - welcomeValue + fee - card.annualFee;

  const reasons: string[] = [];
  if (welcomeValue && card.welcomeBonus) {
    const w = card.welcomeBonus;
    const spend = prefs.seasonSpend ?? airfare;
    reasons.push(
      `${shown != null ? "Your" : "Typical"} welcome offer ${welcomePoints.toLocaleString()} points${shown == null && w.upTo ? ` (yours may be up to ${w.upTo.toLocaleString()}; enter it on Home base)` : ""} after $${w.spend.toLocaleString()} in ${w.months} months; ` +
        (spend >= w.spend ? "your interview travel covers that" : `your interview travel covers about $${Math.round(spend).toLocaleString()} of it`),
    );
    if (w.extra) reasons.push(`The offer also includes ${w.extra}`);
    if (w.endsOn) reasons.push(`Limited-time offer, ends ${w.endsOn}`);
  }
  if (card.airline) {
    const n = flights.filter((f) => f.airline === card.airline).length;
    reasons.push(n ? `${n} of your flights are on this airline` : "None of your picked flights are on this airline yet");
  }
  if (visits.length) {
    const byAirport = new Map<string, number>();
    for (const v of visits) {
      const k = `${v.airport} ${v.label}${v.reach ? ` (${v.reach})` : ""}`;
      byAirport.set(k, (byAirport.get(k) ?? 0) + 1);
    }
    reasons.push(`Lounges: ${[...byAirport].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(", ")}`);
  }
  for (const [network, cap] of Object.entries(card.clubVisitCap ?? {}) as [LoungeNetwork, number][])
    if ((clubVisits.get(network) ?? 0) >= cap) reasons.push(`Uses all ${cap} ${NETWORK_LABEL[network]} visits for the year`);
  if (guests && card.guestFee != null) reasons.push(card.guestFee ? `Guests $${card.guestFee} each per visit` : `Guests free (up to 2)`);
  if (rideCredit) reasons.push(`$${Math.round(rideCredit)} of rideshare credit in the months you fly`);
  if (card.calendarYearCredits) reasons.push("Credits reset each calendar year: open it in December and you can use this year's and next year's");
  if (card.hotelRate && card.hotelRate > 1 && hotelPoints) reasons.push(`${card.hotelRate}x on hotels: ${hotelPoints.toLocaleString()} points on your hotel nights`);
  if (card.portalAirfareRate) reasons.push(`${card.portalAirfareRate}x if you book flights through ${card.issuer}'s travel site`);
  if (card.firstYearFee === 0) reasons.push(`No fee the first year, then $${card.annualFee}`);

  return {
    card,
    owned,
    overBudget: card.annualFee > prefs.maxAnnualFee,
    points: Math.round(points),
    hotelPoints,
    pointsValue,
    welcomeValue,
    creditsValue,
    bagSavings,
    loungeVisits: visits,
    loungeValue,
    welcomePoints,
    guestValue,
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

/** The card with the most lounge value within their fee limit, if it isn't already the top pick. */
export function bestForLounges(scores: CardScore[]): CardScore | undefined {
  return [...scores].filter((s) => !s.owned && !s.overBudget && s.loungeVisits.length).sort((a, b) => b.loungeValue - a.loungeValue)[0];
}

/** A card above their fee limit that would still come out ahead of the top pick, so they can decide. */
export function bestAboveLimit(scores: CardScore[]): CardScore | undefined {
  const top = scores.find((s) => !s.owned && !s.overBudget);
  const over = scores.filter((s) => !s.owned && s.overBudget).sort((a, b) => b.net - a.net)[0];
  return over && (!top || over.net > top.net) ? over : undefined;
}

/** One airport they'll wait in, and the lounges there with who can reach them. */
export type AirportLounges = { airport: string; visits: number; dates: string[]; sites: (LoungeSite & { label: string; reach: string })[] };

/** Every airport they'll wait in, most visits first, with each lounge there. */
export function loungeMap(flights: SeasonFlight[]): AirportLounges[] {
  const by = new Map<string, string[]>();
  for (const f of flights) for (const a of f.departures) by.set(a, [...(by.get(a) ?? []), f.date]);
  return [...by]
    .map(([airport, dates]) => ({
      airport,
      visits: dates.length,
      dates: dates.sort(),
      sites: LOUNGE_SITES.filter((x) => x.airport === airport).map((x) => ({ ...x, label: NETWORK_LABEL[x.network], reach: reachNote(x) })),
    }))
    .sort((a, b) => b.visits - a.visits || a.airport.localeCompare(b.airport));
}
