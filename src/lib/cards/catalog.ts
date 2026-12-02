/**
 * Travel credit cards and airport lounges, for the season recommendation.
 *
 * Terms change often: annual fees, earn rates and lounge rules below were last reviewed on TERMS_CHECKED and are
 * shown with that date. Update this file when issuers change terms. The helper can look up current offers.
 * Point values are conservative cents-per-point estimates the applicant can override.
 */
export const TERMS_CHECKED = "2026-06";
/** When lounge locations, terminal access and guest rules were last reviewed. */
export const LOUNGES_CHECKED = "2026-12";

export type LoungeNetwork =
  | "centurion"
  | "capital_one"
  | "sapphire"
  | "delta_sky_club"
  | "united_club"
  | "admirals_club"
  | "priority_pass";

export const NETWORK_LABEL: Record<LoungeNetwork, string> = {
  centurion: "Centurion Lounge",
  capital_one: "Capital One Lounge",
  sapphire: "Chase Sapphire Lounge",
  delta_sky_club: "Delta Sky Club",
  united_club: "United Club",
  admirals_club: "Admirals Club",
  priority_pass: "Priority Pass lounge",
};

/**
 * How much of a full lounge visit each network is worth: the card lounges are the good ones; airline clubs are
 * solid; Priority Pass lounges are often small, crowded or capacity-controlled.
 */
export const NETWORK_WEIGHT: Record<LoungeNetwork, number> = {
  centurion: 1,
  capital_one: 1,
  sapphire: 1,
  delta_sky_club: 0.75,
  united_club: 0.75,
  admirals_club: 0.75,
  priority_pass: 0.5,
};

/** Airline clubs only let you in when you're flying that airline (or its partners) that day. */
export const CLUB_AIRLINE: Partial<Record<LoungeNetwork, string>> = {
  delta_sky_club: "DL",
  united_club: "UA",
  admirals_club: "AA",
};

/**
 * One lounge: the airport, where it is, and which flights can reach it without leaving security. Many airports
 * keep terminals apart airside, so a lounge is only useful on the airlines that fly from its terminal: `only` lists
 * them, `except` lists the ones that can't reach it. An empty `only` means it can't be reached on a domestic flight.
 */
export type LoungeSite = { network: LoungeNetwork; airport: string; where?: string; only?: string[]; except?: string[] };

const site = (network: LoungeNetwork, airports: string[], extra: Omit<LoungeSite, "network" | "airport"> = {}): LoungeSite[] =>
  airports.map((airport) => ({ network, airport, ...extra }));

/** LaGuardia Terminal B: American, United, Southwest, JetBlue, Air Canada, Frontier. Delta is in Terminal C. */
const LGA_B = ["AA", "UA", "WN", "B6", "AC", "F9"];

/**
 * US lounges by airport, last reviewed with the card terms (TERMS_CHECKED). Not exhaustive: Priority Pass covers
 * many more, and lounges open, move and close, so the cards page asks people to confirm before relying on one.
 */
export const LOUNGE_SITES: LoungeSite[] = [
  // Amex Centurion
  { network: "centurion", airport: "LAX", where: "Tom Bradley International Terminal; reachable airside from every terminal but 1", except: ["WN"] },
  { network: "centurion", airport: "JFK", where: "Terminal 4", only: ["DL"] },
  { network: "centurion", airport: "LGA", where: "Terminal B", only: LGA_B },
  { network: "centurion", airport: "SFO", where: "Terminal 2 near Gate D12 (temporary); all terminals connect airside" },
  { network: "centurion", airport: "SLC", where: "Concourse B near Gate B31" },
  ...site("centurion", ["ATL", "CLT", "DCA", "DEN", "DFW", "IAH", "LAS", "MIA", "PHL", "PHX", "SEA"]),
  // Capital One
  { network: "capital_one", airport: "JFK", where: "Terminal 4", only: ["DL"] },
  { network: "capital_one", airport: "LGA", where: "Capital One Landing, Terminal B", only: LGA_B },
  ...site("capital_one", ["DEN", "DFW", "IAD", "LAS"]),
  // Chase Sapphire
  { network: "sapphire", airport: "BOS", where: "Between Terminals B and C; not reachable from Terminal A (Delta)", except: ["DL"] },
  { network: "sapphire", airport: "LGA", where: "Terminal B", only: LGA_B },
  { network: "sapphire", airport: "JFK", where: "Terminal 4", only: ["DL"] },
  { network: "sapphire", airport: "PHL", where: "Terminals B/C" },
  // Airline clubs (need a same-day ticket on the airline)
  ...site("delta_sky_club", ["ATL", "AUS", "BNA", "BOS", "CLT", "DCA", "DEN", "DFW", "DTW", "EWR", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "MSP", "MSY", "ORD", "PHL", "PHX", "RDU", "SAN", "SEA", "SFO", "SLC", "TPA"]),
  ...site("united_club", ["ATL", "AUS", "BOS", "CLE", "DCA", "DEN", "DFW", "EWR", "IAD", "IAH", "LAS", "LAX", "LGA", "MCO", "ORD", "PHX", "SAN", "SEA", "SFO"]),
  ...site("admirals_club", ["ATL", "AUS", "BOS", "CLT", "DCA", "DEN", "DFW", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "ORD", "PHL", "PHX", "SEA", "SFO"]),
  // Priority Pass (lounges only, not restaurants)
  { network: "priority_pass", airport: "PIT", where: "The Club, Concourse C" },
  { network: "priority_pass", airport: "ORD", where: "Terminal 5 (international) only", only: [] },
  ...site("priority_pass", ["ATL", "BDL", "BOS", "CLT", "DFW", "DTW", "IAD", "JFK", "LAS", "LAX", "MCO", "MSP", "RDU", "SEA", "SFO", "SJC", "SLC"]),
];

/** Lounges of each network by airport, for quick "is there one here" checks. */
export const LOUNGES = Object.fromEntries(
  (Object.keys(NETWORK_LABEL) as LoungeNetwork[]).map((n) => [n, [...new Set(LOUNGE_SITES.filter((x) => x.network === n).map((x) => x.airport))]]),
) as Record<LoungeNetwork, string[]>;

/** Whether a flight on `airline` (null: not picked yet) can reach a lounge. */
export function reachable(site: LoungeSite, airline: string | null) {
  const club = CLUB_AIRLINE[site.network];
  if (club) return airline === club;
  if (site.only) return !!airline && site.only.includes(airline);
  if (site.except) return !airline || !site.except.includes(airline);
  return true;
}

/** The airlines that reach a lounge, in words: "Delta only", "not Southwest", "any airline". */
export function reachNote(site: LoungeSite) {
  const club = CLUB_AIRLINE[site.network];
  const name = (c: string) => AIRLINE_NAME[c] ?? c;
  if (club) return `${name(club)} flights only`;
  if (site.only) return site.only.length ? `${site.only.map(name).join(", ")} only` : "not on domestic flights";
  if (site.except) return `any airline but ${site.except.map(name).join(", ")}`;
  return "any airline";
}

export const AIRLINE_NAME: Record<string, string> = {
  AA: "American", DL: "Delta", UA: "United", WN: "Southwest", AS: "Alaska", B6: "JetBlue", NK: "Spirit", F9: "Frontier", HA: "Hawaiian", AC: "Air Canada",
};

export type Card = {
  id: string;
  name: string;
  issuer: string;
  annualFee: number;
  /** When the first year's fee is waived. */
  firstYearFee?: number;
  /** Points per dollar on airfare booked directly with any airline. */
  airfareRate: number;
  /** Points per dollar on airfare booked through the issuer's travel portal, if better. */
  portalAirfareRate?: number;
  /** Co-brand cards: the airline (IATA) and points per dollar on it. Other airfare earns `airfareRate`. */
  airline?: string;
  airlineRate?: number;
  /** Default cents per point. */
  pointValue: number;
  /** Yearly credit that pays for airfare (or travel generally). */
  travelCredit?: number;
  /** Yearly credit only for airline fees (bags, seats): counts against bag fees. */
  airlineFeeCredit?: number;
  /** Lounge networks it opens, best first (a visit counts the first one reachable). Priority Pass is listed here too. */
  lounges: LoungeNetwork[];
  /** Has Priority Pass (also in `lounges`). */
  priorityPass?: boolean;
  /** Yearly caps on airline-club visits, e.g. Platinum's 10 Delta Sky Club visits. */
  clubVisitCap?: Partial<Record<LoungeNetwork, number>>;
  /** What a guest costs per visit at its own lounges: 0 is free, undefined means guests aren't allowed or practical. */
  guestFee?: number;
  /** Typical public welcome offer; personalized offers can be higher. */
  welcomeBonus?: WelcomeBonus;
  /** Rideshare credit (Uber or Lyft) per calendar month: rides to and from airports use it. Extra in December for Amex. */
  rideshareMonthly?: number;
  rideshareDecemberExtra?: number;
  /** Credits reset each calendar year (not card anniversary): open in December and a January season gets two years. */
  calendarYearCredits?: boolean;
  /** Free first checked bag on its airline. */
  freeBag?: boolean;
  /** Points per dollar on hotels booked directly, and through the issuer's travel site if better. Defaults to 1. */
  hotelRate?: number;
  portalHotelRate?: number;
  perks: string[];
  /** Where these terms came from. */
  sources?: string[];
};

export type WelcomeBonus = {
  /** Points or miles. */
  points: number;
  /** Plus any statement credit, in dollars. */
  cash?: number;
  /** Spend this much... */
  spend: number;
  /** ...within this many months of opening. */
  months: number;
  /** Anything else in the offer (companion certificate, etc.), as words. */
  extra?: string;
  /** Limited-time offers: the last day to apply, YYYY-MM-DD. */
  endsOn?: string;
  /** Targeted offers can reach this many points. */
  upTo?: number;
};

export const CARDS: Card[] = [
  {
    id: "venture_x",
    name: "Capital One Venture X",
    issuer: "Capital One",
    annualFee: 395,
    airfareRate: 2,
    portalAirfareRate: 5,
    pointValue: 1.5,
    travelCredit: 300,
    lounges: ["capital_one", "priority_pass"],
    welcomeBonus: { points: 75000, spend: 4000, months: 3 },
    guestFee: 45,
    priorityPass: true,
    perks: ["$300 credit on Capital One Travel bookings", "10,000 bonus miles each anniversary", "Global Entry / TSA PreCheck credit"],
  },
  {
    id: "amex_platinum",
    name: "American Express Platinum",
    issuer: "American Express",
    annualFee: 895,
    airfareRate: 5,
    pointValue: 1.5,
    airlineFeeCredit: 200,
    lounges: ["centurion", "delta_sky_club", "priority_pass"],
    welcomeBonus: { points: 80000, spend: 8000, months: 6, upTo: 175000 },
    clubVisitCap: { delta_sky_club: 10 },
    guestFee: 50,
    rideshareMonthly: 15,
    rideshareDecemberExtra: 20,
    calendarYearCredits: true,
    priorityPass: true,
    perks: ["5x on flights booked with the airline", "Delta Sky Club when flying Delta (visit limits apply)", "Global Entry / TSA PreCheck credit"],
  },
  {
    id: "chase_sapphire_reserve",
    name: "Chase Sapphire Reserve",
    issuer: "Chase",
    annualFee: 795,
    airfareRate: 4,
    portalAirfareRate: 8,
    pointValue: 1.5,
    travelCredit: 300,
    lounges: ["sapphire", "priority_pass"],
    welcomeBonus: { points: 100000, spend: 5000, months: 3 },
    guestFee: 0,
    rideshareMonthly: 10,
    priorityPass: true,
    perks: ["$300 annual travel credit", "4x on flights booked direct", "Global Entry / TSA PreCheck credit"],
  },
  {
    id: "chase_sapphire_preferred",
    name: "Chase Sapphire Preferred",
    issuer: "Chase",
    annualFee: 95,
    airfareRate: 2,
    portalAirfareRate: 5,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 75000, spend: 5000, months: 3 },
    perks: ["Trip delay and baggage insurance", "Transfers to airline partners"],
  },
  {
    id: "amex_gold",
    name: "American Express Gold",
    issuer: "American Express",
    annualFee: 325,
    airfareRate: 3,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 6000, months: 6 },
    rideshareMonthly: 10,
    perks: ["3x on flights booked with the airline", "4x at restaurants (interview-trip meals)"],
  },
  {
    id: "citi_strata_premier",
    name: "Citi Strata Premier",
    issuer: "Citi",
    annualFee: 95,
    airfareRate: 3,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 4000, months: 3 },
    perks: ["3x on air travel and hotels", "Transfers to airline partners"],
  },
  {
    id: "capital_one_venture",
    name: "Capital One Venture",
    issuer: "Capital One",
    annualFee: 95,
    airfareRate: 2,
    portalAirfareRate: 5,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 75000, spend: 4000, months: 3 },
    perks: ["2x on everything", "Global Entry / TSA PreCheck credit"],
  },
  {
    id: "delta_gold",
    name: "Delta SkyMiles Gold Amex",
    issuer: "American Express",
    annualFee: 150,
    firstYearFee: 0,
    airfareRate: 1,
    airline: "DL",
    airlineRate: 2,
    pointValue: 1.1,
    lounges: [],
    welcomeBonus: { points: 50000, spend: 2000, months: 6 },
    freeBag: true,
    perks: ["First checked bag free on Delta", "Priority boarding on Delta"],
  },
  {
    id: "delta_reserve",
    name: "Delta SkyMiles Reserve Amex",
    issuer: "American Express",
    annualFee: 650,
    airfareRate: 1,
    airline: "DL",
    airlineRate: 3,
    pointValue: 1.1,
    lounges: ["delta_sky_club"],
    welcomeBonus: { points: 70000, spend: 5000, months: 6 },
    clubVisitCap: { delta_sky_club: 15 },
    freeBag: true,
    perks: ["Delta Sky Club when flying Delta (visit limits apply)", "First checked bag free", "Companion certificate"],
  },
  {
    id: "united_explorer",
    name: "United Explorer",
    issuer: "Chase",
    annualFee: 150,
    firstYearFee: 0,
    airfareRate: 1,
    airline: "UA",
    airlineRate: 2,
    pointValue: 1.2,
    lounges: [],
    welcomeBonus: { points: 50000, spend: 3000, months: 3 },
    freeBag: true,
    perks: ["First checked bag free on United", "2 United Club passes a year", "Global Entry / TSA PreCheck credit"],
  },
  {
    id: "united_club_infinite",
    name: "United Club Infinite",
    issuer: "Chase",
    annualFee: 695,
    airfareRate: 1,
    airline: "UA",
    airlineRate: 4,
    pointValue: 1.2,
    lounges: ["united_club"],
    welcomeBonus: { points: 80000, spend: 5000, months: 3 },
    guestFee: 0,
    freeBag: true,
    perks: ["United Club membership", "First and second checked bags free on United"],
  },
  {
    id: "aa_platinum_select",
    name: "Citi / AAdvantage Platinum Select",
    issuer: "Citi",
    annualFee: 99,
    firstYearFee: 0,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 2,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 50000, spend: 2500, months: 3 },
    freeBag: true,
    perks: ["First checked bag free on American", "Preferred boarding"],
  },
  {
    id: "aa_executive",
    name: "Citi / AAdvantage Executive",
    issuer: "Citi",
    annualFee: 595,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 4,
    pointValue: 1.4,
    lounges: ["admirals_club"],
    welcomeBonus: { points: 70000, spend: 7000, months: 3 },
    guestFee: 0,
    freeBag: true,
    perks: ["Admirals Club membership", "First checked bag free on American"],
  },
  {
    id: "southwest_priority",
    name: "Southwest Rapid Rewards Priority",
    issuer: "Chase",
    annualFee: 229,
    airfareRate: 1,
    airline: "WN",
    airlineRate: 3,
    pointValue: 1.3,
    travelCredit: 75,
    lounges: [],
    welcomeBonus: { points: 50000, spend: 1000, months: 3 },
    freeBag: true,
    perks: ["First checked bag free on Southwest", "$75 Southwest credit each year"],
  },
  {
    id: "alaska_ascent",
    name: "Alaska Atmos Rewards Ascent",
    issuer: "Bank of America",
    annualFee: 95,
    airfareRate: 1,
    airline: "AS",
    airlineRate: 3,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 3000, months: 3 },
    freeBag: true,
    perks: ["First checked bag free on Alaska", "Yearly companion fare"],
  },
  {
    id: "wells_fargo_autograph",
    name: "Wells Fargo Autograph",
    issuer: "Wells Fargo",
    annualFee: 0,
    airfareRate: 3,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 20000, spend: 1000, months: 3 },
    perks: ["No annual fee", "3x on travel"],
  },
];

export const cardById = (id: string) => CARDS.find((c) => c.id === id);
