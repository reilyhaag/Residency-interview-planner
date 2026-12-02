/**
 * Travel credit cards and airport lounges, for the season recommendation.
 *
 * Terms change often: annual fees, earn rates and lounge rules below were last reviewed on TERMS_CHECKED and are
 * shown with that date. Update this file when issuers change terms. The helper can look up current offers.
 * Point values are conservative cents-per-point estimates the applicant can override.
 */
export const TERMS_CHECKED = "2026-06";

export type LoungeNetwork =
  | "centurion"
  | "capital_one"
  | "sapphire"
  | "delta_sky_club"
  | "united_club"
  | "admirals_club";

export const NETWORK_LABEL: Record<LoungeNetwork, string> = {
  centurion: "Centurion Lounge",
  capital_one: "Capital One Lounge",
  sapphire: "Chase Sapphire Lounge",
  delta_sky_club: "Delta Sky Club",
  united_club: "United Club",
  admirals_club: "Admirals Club",
};

/** Airline clubs only let you in when you're flying that airline (or its partners) that day. */
export const CLUB_AIRLINE: Partial<Record<LoungeNetwork, string>> = {
  delta_sky_club: "DL",
  united_club: "UA",
  admirals_club: "AA",
};

/** Major US airports with each network. Not exhaustive; Priority Pass is left out because coverage varies by lounge. */
export const LOUNGES: Record<LoungeNetwork, string[]> = {
  centurion: ["ATL", "CLT", "DCA", "DEN", "DFW", "IAH", "JFK", "LAS", "LAX", "LGA", "MIA", "PHL", "PHX", "SEA", "SFO"],
  capital_one: ["DEN", "DFW", "IAD", "LAS"],
  sapphire: ["BOS", "LGA", "PHL"],
  delta_sky_club: ["ATL", "AUS", "BNA", "BOS", "CLT", "DCA", "DEN", "DFW", "DTW", "EWR", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "MSP", "MSY", "ORD", "PHL", "PHX", "RDU", "SAN", "SEA", "SFO", "SLC", "TPA"],
  united_club: ["ATL", "AUS", "BOS", "CLE", "DCA", "DEN", "DFW", "EWR", "IAD", "IAH", "LAS", "LAX", "LGA", "MCO", "ORD", "PHX", "SAN", "SEA", "SFO"],
  admirals_club: ["ATL", "AUS", "BOS", "CLT", "DCA", "DEN", "DFW", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "ORD", "PHL", "PHX", "SEA", "SFO"],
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
  lounges: LoungeNetwork[];
  /** Has Priority Pass (counted as a perk, not per airport). */
  priorityPass?: boolean;
  /** Free first checked bag on its airline. */
  freeBag?: boolean;
  /** Points per dollar on hotels booked directly, and through the issuer's travel site if better. Defaults to 1. */
  hotelRate?: number;
  portalHotelRate?: number;
  /** The public new-cardmember offer. */
  welcomeBonus?: WelcomeBonus;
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
    lounges: ["capital_one"],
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
    lounges: ["centurion", "delta_sky_club"],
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
    lounges: ["sapphire"],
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
    perks: ["No annual fee", "3x on travel"],
  },
];

export const cardById = (id: string) => CARDS.find((c) => c.id === id);
