/**
 * Travel credit cards and airport lounges, for the season recommendation.
 *
 * Terms change often: annual fees, earn rates and lounge rules below were last reviewed on TERMS_CHECKED and are
 * shown with that date. Update this file when issuers change terms. The helper can look up current offers.
 * Point values are conservative cents-per-point estimates the applicant can override.
 */
export const TERMS_CHECKED = "2026-12";
/** Checked against tracker sites (The Points Guy, Doctor of Credit, One Mile at a Time, Upgraded Points, NerdWallet), not issuer pages. */
export const TERMS_SOURCE = "travel-card trackers";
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
  { network: "capital_one", airport: "DCA", where: "Capital One Landing" },
  ...site("capital_one", ["DEN", "DFW", "IAD", "LAS"]),
  // Chase Sapphire
  { network: "sapphire", airport: "BOS", where: "Between Terminals B and C; not reachable from Terminal A (Delta)", except: ["DL"] },
  { network: "sapphire", airport: "LGA", where: "Terminal B", only: LGA_B },
  // JFK Terminal 4 has been temporarily closed since about Oct 2026, so it's left out until it reopens.
  { network: "sapphire", airport: "PHL", where: "Terminals B/C" },
  { network: "sapphire", airport: "DFW", where: "Terminal D; Skylink connects every terminal airside" },
  { network: "sapphire", airport: "IAD", where: "Concourse A (Etihad co-branded)" },
  { network: "sapphire", airport: "LAS", where: "Terminal 1" },
  { network: "sapphire", airport: "PHX", where: "Terminal 4" },
  { network: "sapphire", airport: "SAN", where: "Terminal 2" },
  // Airline clubs (need a same-day ticket on the airline)
  ...site("delta_sky_club", ["ATL", "AUS", "BNA", "BOS", "CLT", "DCA", "DEN", "DFW", "DTW", "EWR", "FLL", "HNL", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "MSP", "MSY", "ORD", "PDX", "PHL", "PHX", "RDU", "SAN", "SEA", "SFO", "SLC", "TPA"]),
  ...site("united_club", ["ATL", "AUS", "BNA", "BOS", "CLE", "CLT", "DEN", "DFW", "EWR", "FLL", "HNL", "IAD", "IAH", "LAS", "LAX", "LGA", "MCO", "MSP", "ORD", "PDX", "PHL", "PHX", "SAN", "SEA", "SFO", "SNA", "TPA"]),
  // SEA and SAN have partner lounges only (Alaska Lounge, Aspire), not American-run clubs.
  ...site("admirals_club", ["ATL", "AUS", "BNA", "BOS", "CLT", "DCA", "DEN", "DFW", "EWR", "IAH", "JFK", "LAS", "LAX", "LGA", "MCO", "MIA", "ORD", "PHL", "PHX", "RDU", "SFO", "STL", "TPA"]),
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
  AA: "American", DL: "Delta", UA: "United", WN: "Southwest", AS: "Alaska", B6: "JetBlue", NK: "Spirit", F9: "Frontier", HA: "Hawaiian", AC: "Air Canada", G4: "Allegiant", SY: "Sun Country", MX: "Breeze", XP: "Avelo",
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
    hotelRate: 2,
    portalHotelRate: 10,
    pointValue: 1.5,
    travelCredit: 300,
    lounges: ["capital_one", "priority_pass"],
    welcomeBonus: { points: 75000, spend: 4000, months: 3 },
    // Since Feb 2026: Capital One Lounge guests $45 each (free only after $75k a year); Priority Pass guests $35.
    guestFee: 45,
    priorityPass: true,
    perks: ["$300 credit on Capital One Travel bookings", "10,000 bonus miles each anniversary", "10x hotels, 5x flights through Capital One Travel", "Global Entry / TSA PreCheck credit"],
    sources: ["https://thepointsguy.com/credit-cards/limited-time-card-offers", "https://onemileatatime.com/news/capital-one-venture-x-lounge-access-changes/"],
  },
  {
    id: "amex_platinum",
    name: "American Express Platinum",
    issuer: "American Express",
    annualFee: 895,
    airfareRate: 5,
    portalAirfareRate: 5,
    hotelRate: 1,
    portalHotelRate: 5,
    pointValue: 1.5,
    airlineFeeCredit: 200,
    lounges: ["centurion", "delta_sky_club", "priority_pass"],
    // Personalized: "as high as 175,000", shown before you accept. Spend rose to $12,000 in Feb 2026.
    welcomeBonus: { points: 80000, spend: 12000, months: 6, upTo: 175000 },
    clubVisitCap: { delta_sky_club: 10 },
    guestFee: 50,
    rideshareMonthly: 15,
    rideshareDecemberExtra: 20,
    calendarYearCredits: true,
    priorityPass: true,
    perks: [
      "5x on flights booked with the airline",
      "Up to $600 a year on prepaid Fine Hotels + Resorts / Hotel Collection stays (2-night minimum from 2027)",
      "Delta Sky Club when flying Delta (10 visits a year)",
      "Global Entry / TSA PreCheck credit",
    ],
    sources: ["https://upgradedpoints.com/news/amex-platinum-card-increases-spending-requirement/", "https://upgradedpoints.com/news/amex-platinum-benefit-changes-2026/"],
  },
  {
    id: "chase_sapphire_reserve",
    name: "Chase Sapphire Reserve",
    issuer: "Chase",
    annualFee: 795,
    airfareRate: 4,
    portalAirfareRate: 8,
    hotelRate: 4,
    portalHotelRate: 8,
    pointValue: 1.5,
    travelCredit: 300,
    lounges: ["sapphire", "priority_pass"],
    welcomeBonus: { points: 100000, spend: 6000, months: 3 },
    guestFee: 0,
    rideshareMonthly: 10,
    priorityPass: true,
    perks: ["$300 annual travel credit", "4x on flights and hotels booked direct", "$500 a year on The Edit hotels (2+ nights)", "Global Entry / TSA PreCheck credit"],
    sources: ["https://thepointsguy.com/credit-cards/chase-sapphire-reserve-current-offer", "https://www.doctorofcredit.com/chase-sapphire-reserve-enhances-500-the-edit-credit-adds-one-time-250-hotel-credit/"],
  },
  {
    id: "chase_sapphire_preferred",
    name: "Chase Sapphire Preferred",
    issuer: "Chase",
    annualFee: 95,
    airfareRate: 2,
    portalAirfareRate: 5,
    hotelRate: 2,
    portalHotelRate: 5,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 75000, spend: 5000, months: 3 },
    perks: ["$100 a year on hotels booked through Chase Travel", "Global Entry / TSA PreCheck credit", "Trip delay and baggage insurance", "Transfers to airline partners"],
    sources: ["https://onemileatatime.com/guides/best-credit-card-offers-bonuses/", "https://thepointsguy.com/news/chase-sapphire-preferred-refresh-2026"],
  },
  {
    id: "amex_gold",
    name: "American Express Gold",
    issuer: "American Express",
    annualFee: 325,
    airfareRate: 3,
    hotelRate: 1,
    portalHotelRate: 5,
    pointValue: 1.5,
    lounges: [],
    // Personalized: "as high as 100,000". Spend rose to $8,000 in Apr 2026.
    welcomeBonus: { points: 60000, spend: 8000, months: 6, upTo: 100000 },
    rideshareMonthly: 10,
    perks: ["3x on flights booked with the airline", "4x at restaurants (interview-trip meals)", "5x on prepaid hotels through Amex Travel"],
    sources: ["https://thepointsguy.com/news/american-express-gold-refresh-2026", "https://upgradedpoints.com/news/amex-gold-higher-minimum-spend-bonus/"],
  },
  {
    id: "citi_strata_premier",
    name: "Citi Strata Premier",
    issuer: "Citi",
    annualFee: 95,
    airfareRate: 3,
    hotelRate: 3,
    portalHotelRate: 10,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 4000, months: 3 },
    perks: ["3x on air travel and hotels", "$100 off one $500+ hotel stay a year through Citi Travel", "Transfers to airline partners (now including American)"],
    sources: ["https://thepointsguy.com/credit-cards/citi-strata-premier-card", "https://www.doctorofcredit.com/citi-updates-eligibility-on-citi-strata-cards-once-per-life-was-48-months/"],
  },
  {
    id: "citi_strata_elite",
    name: "Citi Strata Elite",
    issuer: "Citi",
    annualFee: 595,
    airfareRate: 1.5,
    portalAirfareRate: 6,
    hotelRate: 1.5,
    portalHotelRate: 12,
    pointValue: 1.5,
    lounges: ["priority_pass"],
    welcomeBonus: { points: 75000, spend: 6000, months: 3 },
    guestFee: 0,
    priorityPass: true,
    calendarYearCredits: true,
    perks: ["$300 a year on 2+ night hotel stays through Citi Travel", "4 Admirals Club passes a year", "6x flights, 12x hotels through Citi Travel", "Global Entry / TSA PreCheck credit"],
    sources: ["https://frequentmiler.com/citi-strata-elite-review/", "https://upgradedpoints.com/credit-cards/reviews/citi-strata-elite-card/"],
  },
  {
    id: "capital_one_venture",
    name: "Capital One Venture",
    issuer: "Capital One",
    annualFee: 95,
    airfareRate: 2,
    hotelRate: 2,
    portalHotelRate: 5,
    pointValue: 1.5,
    lounges: [],
    welcomeBonus: { points: 75000, spend: 4000, months: 3, extra: "a one-time $300 credit for hotels booked through Capital One Travel (limited time)" },
    perks: ["2x on everything", "5x on hotels through Capital One Travel", "Global Entry / TSA PreCheck credit"],
    sources: ["https://www.nerdwallet.com/credit-cards/news/capital-one-venture-limited-time-bonus-september-2026", "https://thepointsguy.com/credit-cards/reviews/capital-one-venture-card-review"],
  },
  {
    id: "wells_fargo_autograph_journey",
    name: "Wells Fargo Autograph Journey",
    issuer: "Wells Fargo",
    annualFee: 95,
    airfareRate: 4,
    hotelRate: 5,
    pointValue: 1.2,
    travelCredit: 50,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 4000, months: 3 },
    perks: ["5x on hotels and 4x on airfare booked direct", "$50 a year off an airline purchase", "Transfers to airline partners"],
    sources: ["https://thepointsguy.com/credit-cards/reviews/wells-fargo-autograph-journey-card-review", "https://www.nerdwallet.com/credit-cards/reviews/wells-fargo-autograph-journey"],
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
    // Offers vary by applicant: Delta's pages showed 40k–50k; trackers report "as high as" 80k since Nov 5, 2026.
    welcomeBonus: { points: 50000, spend: 2000, months: 6, upTo: 80000 },
    freeBag: true,
    perks: ["First checked bag free on Delta (you and up to 8 on the reservation)", "$100 a year on Delta Stays hotels", "$200 Delta flight credit after $10,000 in a year"],
    sources: ["https://pointstopictures.com/news/delta-amex-welcome-offers-november-2026/", "https://thriftytraveler.com/deals/credit-card/delta-credit-card-offers/"],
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
    // "As high as" 125,000 since Nov 5, 2026; offers vary by applicant.
    welcomeBonus: { points: 70000, spend: 5000, months: 6, upTo: 125000 },
    clubVisitCap: { delta_sky_club: 15 },
    rideshareMonthly: 10,
    freeBag: true,
    perks: ["Delta Sky Club when flying Delta (15 visits a year)", "Centurion Lounge when flying Delta on this card", "First checked bag free", "Companion certificate", "$200 a year on Delta Stays hotels"],
    sources: ["https://thriftytraveler.com/guides/credit-card/delta-reserve-new-card-offer/", "https://www.nerdwallet.com/credit-cards/reviews/delta-reserve"],
  },
  {
    id: "united_explorer",
    name: "United Explorer",
    issuer: "Chase",
    annualFee: 150,
    firstYearFee: 0,
    airfareRate: 1,
    airline: "UA",
    // Sources split between 2x and 3x after the April 2026 MileagePlus changes; the lower figure is used.
    airlineRate: 2,
    hotelRate: 2,
    pointValue: 1.2,
    lounges: [],
    welcomeBonus: { points: 70000, spend: 3000, months: 3, extra: "10,000 more miles for adding an authorized user" },
    freeBag: true,
    perks: ["First checked bag free on United (you and 1 companion)", "2 United Club passes a year", "$100 a year on United Hotels", "Global Entry / TSA PreCheck credit"],
    sources: ["https://www.doctorofcredit.com/chase-united-explorer-70000-85000-miles-signup-bonus/", "https://frequentmiler.com/chase-united-explorer-card-adds-credits-increases-fee/"],
  },
  {
    id: "united_club_infinite",
    name: "United Club Card",
    issuer: "Chase",
    annualFee: 695,
    airfareRate: 2,
    airline: "UA",
    airlineRate: 5,
    hotelRate: 2,
    pointValue: 1.2,
    lounges: ["united_club"],
    welcomeBonus: { points: 90000, spend: 5000, months: 3, extra: "10,000 more miles for adding an authorized user" },
    guestFee: 0,
    freeBag: true,
    perks: ["United Club membership", "First and second checked bags free on United", "$200 a year on Renowned Hotels", "Global Entry / TSA PreCheck credit"],
    sources: ["https://onemileatatime.com/reviews/credit-cards/chase/united-club-card/", "https://awardwallet.com/credit-cards/united-mileageplus/united-club-card-offer"],
  },
  {
    id: "aa_platinum_select",
    name: "Citi / AAdvantage Platinum Select",
    issuer: "Citi",
    // Rises to $150 on Jan 24, 2027 (first year still waived).
    annualFee: 99,
    firstYearFee: 0,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 2,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 80000, spend: 2000, months: 3 },
    freeBag: true,
    perks: ["First checked bag free on American (you and up to 4 companions)", "Preferred boarding", "Fee goes to $150 from Jan 24, 2027"],
    sources: ["https://frequentmiler.com/citi-aadvantage-platinum-select-card-earn-80k-miles-with-first-year-annual-fee-waived/", "https://thriftytraveler.com/news/credit-card/citi-aadvantage-platinum-select-changes-2026/"],
  },
  {
    id: "aa_executive",
    name: "Citi / AAdvantage Executive",
    issuer: "Citi",
    annualFee: 695,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 4,
    pointValue: 1.4,
    lounges: ["admirals_club"],
    welcomeBonus: { points: 80000, spend: 8000, months: 3 },
    guestFee: 0,
    freeBag: true,
    perks: ["Admirals Club membership", "First checked bag free on American", "Up to $180 a year in Lyft credit", "Global Entry / TSA PreCheck credit"],
    sources: ["https://www.citigroup.com/global/news/press-release/2026/american-airlines-citi-elevate-premium-travel-enhanced-citi-aadvantage-executive-world-legend-mastercard", "https://onemileatatime.com/reviews/credit-cards/citi/citi-aadvantage-executive-card-bonus/"],
  },
  {
    id: "southwest_priority",
    name: "Southwest Rapid Rewards Priority",
    issuer: "Chase",
    annualFee: 229,
    airfareRate: 1,
    airline: "WN",
    airlineRate: 4,
    pointValue: 1.3,
    lounges: [],
    // Limited-time 90,000; reported to end Dec 2, 2026 (possibly extended to Dec 14). The usual offer is lower.
    welcomeBonus: { points: 90000, spend: 3000, months: 3, endsOn: "2026-12-14" },
    freeBag: true,
    perks: ["First checked bag free on Southwest (you and up to 8 on the reservation)", "Seat selection at booking", "7,500 points each anniversary"],
    sources: ["https://www.doctorofcredit.com/chase-southwest-personal-cards-80000-90000-points-signup-bonus-2/", "https://eyeoftheflyer.com/2026/11/10/southwest-companion-pass-credit-card-welcome-offer-2026/"],
  },
  {
    id: "alaska_ascent",
    name: "Atmos Rewards Ascent (Alaska / Hawaiian)",
    issuer: "Bank of America",
    annualFee: 95,
    airfareRate: 1,
    airline: "AS",
    airlineRate: 3,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 70000, spend: 2500, months: 3, extra: "a $99 Companion Fare" },
    freeBag: true,
    perks: ["First checked bag free on Alaska and Hawaiian (you and up to 6)", "Yearly companion fare after $6,000 spend"],
    sources: ["https://www.crazy4points.com/alerts/atmos-rewards-ascent-visa-80k-companion-fare-oct-2026", "https://onemileatatime.com/reviews/credit-cards/bank-of-america/atmos-rewards-ascent-card-bonus/"],
  },
  {
    id: "wells_fargo_autograph",
    name: "Wells Fargo Autograph",
    issuer: "Wells Fargo",
    annualFee: 0,
    airfareRate: 3,
    hotelRate: 3,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 20000, spend: 1000, months: 3 },
    perks: ["No annual fee", "3x on travel, including hotels"],
    sources: ["https://www.wellsfargo.com/credit-cards/autograph-visa/terms/", "https://www.nerdwallet.com/credit-cards/reviews/wells-fargo-autograph"],
  },
  // ---- Added Dec 2026. Offers here come from tracker search excerpts (issuer pages weren't reachable); where
  // sources disagreed, the lower offer is used. Spirit's cards closed in May 2026 when Spirit stopped flying, and the
  // Barclays AAdvantage Aviator cards became Citi cards in April 2026, so neither is listed.
  {
    id: "delta_blue",
    name: "Delta SkyMiles Blue Amex",
    issuer: "American Express",
    annualFee: 0,
    airfareRate: 1,
    airline: "DL",
    airlineRate: 2,
    pointValue: 1.1,
    lounges: [],
    // The listed 10k offer's end date was Nov 4, 2026; the current one is unconfirmed.
    welcomeBonus: { points: 10000, spend: 1000, months: 6 },
    perks: ["No annual fee", "20% back on Delta inflight purchases", "No free checked bag"],
    sources: ["https://thepointsguy.com/credit-cards/reviews/blue-delta-skymiles-credit-card-review/"],
  },
  {
    id: "delta_platinum",
    name: "Delta SkyMiles Platinum Amex",
    issuer: "American Express",
    annualFee: 350,
    airfareRate: 1,
    airline: "DL",
    airlineRate: 3,
    hotelRate: 3,
    pointValue: 1.1,
    lounges: [],
    // Limited-time 90k ended Nov 4, 2026; 60k is the most recent standing offer seen (unconfirmed).
    welcomeBonus: { points: 60000, spend: 3000, months: 6 },
    rideshareMonthly: 10,
    freeBag: true,
    perks: ["First checked bag free on Delta, and a second on domestic Delta flights since June 2026", "Companion certificate each renewal (US Main Cabin round trip)", "Global Entry / TSA PreCheck credit", "No Sky Club access"],
    sources: ["https://www.nerdwallet.com/credit-cards/news/delta-skymiles-cards-unveil-enhanced-benefits-june-2026", "https://upgradedpoints.com/news/delta-amex-best-ever-welcome-offers-2026"],
  },
  {
    id: "united_gateway",
    name: "United Gateway",
    issuer: "Chase",
    annualFee: 0,
    airfareRate: 1,
    airline: "UA",
    airlineRate: 2,
    pointValue: 1.2,
    lounges: [],
    welcomeBonus: { points: 40000, spend: 1000, months: 3, extra: "10,000 more miles for adding an authorized user" },
    perks: ["No annual fee", "25% back on United inflight purchases", "Free checked bags only after $10,000 spend in a year"],
    sources: ["https://www.nerdwallet.com/credit-cards/news/united-credit-cards-new-welcome-offers-october-2026"],
  },
  {
    id: "united_quest",
    name: "United Quest",
    issuer: "Chase",
    annualFee: 350,
    airfareRate: 1,
    airline: "UA",
    // Sources split (4x from the card vs. "10x total" with MileagePlus base miles); the card's 4x is used.
    airlineRate: 4,
    pointValue: 1.2,
    travelCredit: 200,
    lounges: [],
    welcomeBonus: { points: 80000, spend: 4000, months: 3, extra: "10,000 more miles for adding an authorized user" },
    freeBag: true,
    perks: ["First and second checked bags free on United (you and 1 companion)", "$200 United TravelBank cash each year", "Up to $100 a year in rideshare credit", "Global Entry / TSA PreCheck credit"],
    sources: ["https://thepointsguy.com/credit-cards/reviews/united-quest-card-review/", "https://awardwallet.com/credit-cards/united-mileageplus/united-quest-card/"],
  },
  {
    id: "aa_mileup",
    name: "Citi / AAdvantage MileUp",
    issuer: "Citi",
    annualFee: 0,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 2,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 15000, cash: 100, spend: 500, months: 3 },
    perks: ["No annual fee", "2x at grocery stores", "No free checked bag"],
    sources: ["https://creditcards.aa.com/citi-mileup-card-american-airlines-direct", "https://www.nerdwallet.com/credit-cards/reviews/citi-aadvantage-mileup"],
  },
  {
    id: "aa_globe",
    name: "Citi / AAdvantage Globe",
    issuer: "Citi",
    annualFee: 350,
    airfareRate: 1,
    airline: "AA",
    airlineRate: 3,
    hotelRate: 1,
    pointValue: 1.4,
    lounges: ["admirals_club"],
    clubVisitCap: { admirals_club: 4 },
    // Sources split between 90k after $5,000 in 4 months and 60k after $4,000 in 3; the lower is used.
    welcomeBonus: { points: 60000, spend: 4000, months: 3, upTo: 90000 },
    freeBag: true,
    perks: ["4 Admirals Club passes a year", "First checked bag free on American", "Companion certificate each anniversary ($99 fee)", "Up to $100 a year back on inflight purchases", "Global Entry / TSA PreCheck credit"],
    sources: ["https://www.doctorofcredit.com/citi-aadvantage-globe-card-launches-with-90000-points-bonus-350-fee/", "https://www.nerdwallet.com/credit-cards/reviews/citi-aadvantage-globe"],
  },
  {
    id: "southwest_plus",
    name: "Southwest Rapid Rewards Plus",
    issuer: "Chase",
    annualFee: 99,
    airfareRate: 1,
    airline: "WN",
    airlineRate: 2,
    pointValue: 1.3,
    lounges: [],
    // Chase's limited-time page showed 80k; Upgraded Points lists 50k as current. The lower is used.
    welcomeBonus: { points: 50000, spend: 1000, months: 3, upTo: 80000 },
    freeBag: true,
    perks: ["First checked bag free on Southwest (you and up to 8 on the reservation)", "3,000 points each anniversary"],
    sources: ["https://www.nerdwallet.com/credit-cards/reviews/southwest-rapid-rewards-plus", "https://upgradedpoints.com/credit-cards/reviews/chase-southwest-rapid-rewards-plus-credit-card/welcome-offer-history/"],
  },
  {
    id: "southwest_premier",
    name: "Southwest Rapid Rewards Premier",
    issuer: "Chase",
    annualFee: 149,
    airfareRate: 1,
    airline: "WN",
    airlineRate: 3,
    pointValue: 1.3,
    lounges: [],
    welcomeBonus: { points: 55000, spend: 1500, months: 3, upTo: 85000 },
    freeBag: true,
    perks: ["First checked bag free on Southwest", "6,000 points each anniversary", "Only one personal Southwest card's bonus every 24 months"],
    sources: ["https://thepointsguy.com/credit-cards/reviews/southwest-rapid-rewards-premier-card-review/", "https://www.nerdwallet.com/credit-cards/reviews/southwest-rapid-rewards-premier"],
  },
  {
    id: "atmos_summit",
    name: "Atmos Rewards Summit (Alaska / Hawaiian)",
    issuer: "Bank of America",
    annualFee: 395,
    airfareRate: 1,
    airline: "AS",
    airlineRate: 3,
    pointValue: 1.4,
    lounges: [],
    welcomeBonus: { points: 100000, spend: 6000, months: 3, extra: "a 25,000-point Global Companion Award" },
    freeBag: true,
    perks: ["8 Alaska Lounge passes a year", "First checked bag free on Alaska and Hawaiian (you and up to 6)", "Companion award each anniversary", "Global Entry / TSA PreCheck credit"],
    sources: ["https://awardwallet.com/credit-cards/alaska-atmos-rewards/atmos-summit-visa-offer/", "https://thepointsguy.com/credit-cards/reviews/atmos-rewards-summit-card-review/"],
  },
  {
    id: "jetblue",
    name: "JetBlue Card",
    issuer: "Barclays",
    annualFee: 0,
    airfareRate: 1,
    airline: "B6",
    airlineRate: 3,
    pointValue: 1.3,
    lounges: [],
    welcomeBonus: { points: 10000, spend: 1000, months: 3 },
    perks: ["No annual fee", "No free checked bag"],
    sources: ["https://www.nerdwallet.com/credit-cards/reviews/jetblue-card"],
  },
  {
    id: "jetblue_plus",
    name: "JetBlue Plus",
    issuer: "Barclays",
    annualFee: 99,
    airfareRate: 1,
    airline: "B6",
    airlineRate: 6,
    pointValue: 1.3,
    lounges: [],
    // Offers seen: 40k, 60k and a limited-time 70k; the current one is unconfirmed.
    welcomeBonus: { points: 40000, spend: 1000, months: 3, upTo: 70000 },
    freeBag: true,
    perks: ["First checked bag free on JetBlue (you and up to 3 companions)"],
    sources: ["https://www.nerdwallet.com/credit-cards/reviews/jetblue-plus", "https://upgradedpoints.com/news/jetblue-plus-card-sign-up-bonus/"],
  },
  {
    id: "jetblue_premier",
    name: "JetBlue Premier",
    issuer: "Barclays",
    annualFee: 499,
    airfareRate: 1,
    airline: "B6",
    airlineRate: 6,
    pointValue: 1.3,
    lounges: ["priority_pass"],
    priorityPass: true,
    welcomeBonus: { points: 70000, spend: 5000, months: 3, upTo: 100000 },
    freeBag: true,
    perks: ["Priority Pass lounges", "First checked bag free on JetBlue", "Up to $300 a year on TrueBlue Travel bookings", "Global Entry / TSA PreCheck credit"],
    sources: ["https://thepointsguy.com/credit-cards/reviews/jetblue-premier-card-review", "https://www.nerdwallet.com/credit-cards/news/jetblue-premier-new-perks"],
  },
  {
    id: "frontier",
    name: "Frontier Airlines World Mastercard",
    issuer: "Barclays",
    annualFee: 99,
    airfareRate: 1,
    airline: "F9",
    airlineRate: 5,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 60000, spend: 1000, months: 3 },
    perks: ["$100 flight voucher each year after $2,500 spend", "Card spend counts toward Frontier status", "Frontier bumps passengers far more often than other US airlines"],
    sources: ["https://awardwallet.com/news/airlines/frontier-airlines-overhauls-loyalty-program/", "https://www.nerdwallet.com/credit-cards/reviews/frontier-airlines-card"],
  },
  {
    id: "breeze",
    name: "Breeze Easy Visa Signature",
    issuer: "Barclays",
    annualFee: 89,
    airfareRate: 1,
    airline: "MX",
    // Up to 10x on Breeze's bundled fares; base fares earn less (tiers unconfirmed).
    airlineRate: 5,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 30000, spend: 2000, months: 3, upTo: 40000 },
    perks: ["No free checked bag or carry-on"],
    sources: ["https://upgradedpoints.com/news/breeze-airways-new-credit-card/", "https://www.nerdwallet.com/credit-cards/learn/breeze-credit-card"],
  },
  {
    id: "sun_country",
    name: "Sun Country Airlines Visa Signature",
    issuer: "Synchrony",
    annualFee: 89,
    airfareRate: 1,
    airline: "SY",
    airlineRate: 3,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 25000, spend: 1000, months: 3 },
    perks: ["Allegiant bought Sun Country in May 2026; the cards still run separately"],
    sources: ["https://www.doctorofcredit.com/sun-country-credit-card-35000-point-bonus/", "https://awardwallet.com/news/airlines/allegiant-sun-country-merger/"],
  },
  {
    id: "allegiant",
    name: "Allegiant Allways Rewards Visa",
    issuer: "Bank of America",
    annualFee: 59,
    airfareRate: 1,
    airline: "G4",
    // Earn rate on Allegiant unconfirmed; 3x is its long-standing rate.
    airlineRate: 3,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 25000, spend: 1000, months: 3 },
    perks: ["Points worth $0.01 each toward Allegiant"],
    sources: ["https://www.nerdwallet.com/credit-cards/reviews/allegiant"],
  },
  {
    id: "avelo",
    name: "Avelo Airlines World Elite Mastercard",
    issuer: "Cardless",
    annualFee: 99,
    airfareRate: 2,
    airline: "XP",
    airlineRate: 5,
    hotelRate: 2,
    pointValue: 1,
    lounges: [],
    welcomeBonus: { points: 25000, spend: 1000, months: 3, extra: "paid as $250 in Avelo Cash" },
    perks: ["5% back on Avelo, 2% on everything else (Avelo Cash, only for Avelo)", "Free carry-on and seat selection on Avelo"],
    sources: ["https://www.nerdwallet.com/credit-cards/news/avelo-airlines-launches-credit-card"],
  },
];

export const cardById = (id: string) => CARDS.find((c) => c.id === id);
