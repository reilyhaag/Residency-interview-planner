// Shared by the server and the browser: no server-only imports.
import type { FlightOffer } from "./types";

/**
 * How likely a flight is to go wrong, and how likely that is to make them miss the interview.
 *
 * Getting bumped (involuntary denied boarding) is rare on US airlines now: well under 1 in 10,000 passengers.
 * Cancellations, missed connections and long delays are what actually strand people, so all of them count here.
 * What matters for an interview is whether there's a way back: a cancelled 7 am flight with four later
 * departures on the same airline is an annoyance; a cancelled last flight of the day is a missed interview.
 */

export type CarrierStats = {
  /** Share of scheduled flights cancelled, in percent. */
  cancelPct: number;
  /** Involuntary denied boardings per 10,000 passengers. */
  bumpsPer10k: number;
  /** Share of flights arriving within 15 minutes of schedule, in percent. */
  onTimePct: number;
};

export const CARRIER_STATS_PERIOD = "mostly full-year 2025, Spirit and Frontier from 2026";
export const CARRIER_STATS_SOURCE = "US DOT Air Travel Consumer Report figures as reported in the travel press";

/**
 * Taken from press summaries of the DOT reports (the DOT and BTS sites weren't reachable to check directly), so
 * treat them as approximate. Where sources disagreed or nothing was found, the industry figure is used. Reviewed 2026-12.
 */
export const INDUSTRY: CarrierStats = { cancelPct: 1.5, bumpsPer10k: 0.28, onTimePct: 76.4 };

export const CARRIER_STATS: Record<string, CarrierStats> = {
  // American and its regionals do most of the bumping (about 60% of 2025's total). Reportedly stopped
  // involuntary bumping from Sep 30, 2026; unconfirmed, so the 2025 rate stays.
  AA: { cancelPct: 2.2, bumpsPer10k: 0.72, onTimePct: 73.5 },
  DL: { cancelPct: INDUSTRY.cancelPct, bumpsPer10k: 0, onTimePct: 79.2 },
  UA: { cancelPct: INDUSTRY.cancelPct, bumpsPer10k: 0.02, onTimePct: 76.9 },
  WN: { cancelPct: 0.84, bumpsPer10k: 0.01, onTimePct: 77.8 },
  AS: { cancelPct: 1.24, bumpsPer10k: 0.08, onTimePct: 77.2 },
  B6: { cancelPct: 3.3, bumpsPer10k: INDUSTRY.bumpsPer10k, onTimePct: 72.3 },
  // Spirit's first half of 2026 was far worse than 2025.
  NK: { cancelPct: 7.47, bumpsPer10k: 0.2, onTimePct: 59.8 },
  // Frontier bumps the most by far: about 2.5 per 10,000 in 2025, about 2.7 in Q3 2026.
  F9: { cancelPct: 1.99, bumpsPer10k: 2.51, onTimePct: 70.7 },
  HA: { cancelPct: INDUSTRY.cancelPct, bumpsPer10k: 0.04, onTimePct: 82 },
  G4: { cancelPct: 0.5, bumpsPer10k: 0, onTimePct: 75.8 },
};

/** Regional jets and turboprops: flown by regional partners, the first flights cut when weather or crews run short. */
const REGIONAL = /\b(CRJ|Canadair|ERJ|Embraer (RJ)?1[34]5|Embraer 1[67]5|E1[4-7]\d|Q400|Dash 8|De Havilland|ATR)\b/i;
export const isRegional = (aircraft?: string) => !!aircraft && REGIONAL.test(aircraft);

/** Chance of missing a domestic connection by how long it is (minutes). */
export function misconnectChance(layoverMin: number) {
  // No official misconnect data exists. An analysis of BTS arrival delays (Sep 2023 – Aug 2026, 30 hubs) found about
  // 17% of 45-minute and 8% of 90-minute connections missed, an upper bound (airlines hold some flights).
  if (layoverMin < 45) return 0.2;
  if (layoverMin < 60) return 0.13;
  if (layoverMin < 90) return 0.07;
  if (layoverMin < 120) return 0.04;
  return 0.025;
}

/** Chance a delay alone makes them late, given the minutes to spare between landing and when they must arrive. */
export function lateChance(slackMin: number, onTimePct: number) {
  // About one flight in five lands 15+ minutes late; long delays get rarer quickly.
  const late = (100 - onTimePct) / 100;
  if (slackMin < 30) return late * 0.75;
  if (slackMin < 60) return late * 0.45;
  if (slackMin < 120) return late * 0.25;
  if (slackMin < 180) return late * 0.12;
  if (slackMin < 360) return late * 0.05;
  return late * 0.02;
}

const minutes = (a: string, b: string) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000;
export const statsFor = (carrier: string) => CARRIER_STATS[carrier] ?? INDUSTRY;

export type OfferRisk = {
  /** Chance something goes wrong: a cancellation, a bump, or a missed connection. Percent. */
  disruptPct: number;
  /** Chance they don't make it by the deadline: a disruption with no later flight to fall back on, or a long delay. Percent. */
  missPct: number;
  /** Later flights on the same airline from the same airport that still arrive in time: what they'd be rebooked on. */
  backups: number;
  /** Later flights on other airlines (or from nearby airports) that still arrive in time: a new ticket, at a price. */
  otherBackups: number;
  level: "low" | "medium" | "high";
  reasons: string[];
};

/** Chance a rebooking falls through on each later flight (full, or the same weather), so more backups help less and less. */
const BACKUP_FAILS = 0.55;
/** Other airlines won't rebook you for free, and their last-minute seats are scarce: each one helps much less. */
const OTHER_FAILS = 0.85;

/**
 * Risk for one itinerary. `others` are the rest of the search's results (for backups); `deadline` is when they
 * must have landed, null for a trip home, where a disruption is a nuisance, not a missed interview.
 */
export function offerRisk(
  o: Pick<FlightOffer, "airline" | "from" | "departLocal" | "arriveLocal" | "segments" | "provider">,
  others: Pick<FlightOffer, "airline" | "from" | "departLocal" | "arriveLocal">[],
  deadline: string | null,
): OfferRisk {
  const reasons: string[] = [];
  let ok = 1; // chance nothing goes wrong
  const segs = o.segments.filter((x) => x.from && x.to);
  for (const seg of segs) {
    const st = statsFor(seg.carrier || o.airline);
    const cancel = (st.cancelPct / 100) * (isRegional(seg.aircraft) ? 1.6 : 1);
    ok *= (1 - cancel) * (1 - st.bumpsPer10k / 10_000);
  }
  const own = statsFor(o.airline);
  if (own.bumpsPer10k >= 1) reasons.push(`${o.airline} bumps far more passengers than other airlines (${own.bumpsPer10k} per 10,000)`);
  if (own.cancelPct >= 3) reasons.push(`${o.airline} cancels about ${own.cancelPct}% of flights`);
  if (segs.some((x) => isRegional(x.aircraft))) reasons.push("Regional jet on part of the trip (these are cancelled more often)");
  for (let i = 0; i + 1 < segs.length; i++) {
    const lay = minutes(segs[i].arriveLocal, segs[i + 1].departLocal);
    if (!Number.isFinite(lay)) continue;
    const p = misconnectChance(lay) * (segs[i].oftenDelayed ? 1.6 : 1);
    ok *= 1 - p;
    if (lay < 60) reasons.push(`Tight ${Math.round(lay)}-minute connection at ${segs[i].to}`);
  }
  if (segs.some((x) => x.oftenDelayed)) reasons.push("Google flags a flight here as often delayed 30+ minutes");
  const disrupt = 1 - ok;

  const later = others.filter((x) => x !== o && x.departLocal > o.departLocal && (!deadline || x.arriveLocal <= deadline));
  const backups = later.filter((x) => x.airline === o.airline && x.from === o.from).length;
  const otherBackups = Math.min(5, later.length - backups);

  let miss = 0;
  if (deadline) {
    const slack = minutes(o.arriveLocal, deadline);
    const late = lateChance(slack, statsFor(o.airline).onTimePct) * (segs.some((x) => x.oftenDelayed) ? 1.6 : 1);
    miss = disrupt * BACKUP_FAILS ** backups * OTHER_FAILS ** otherBackups + late * (1 - disrupt);
    if (backups === 0) reasons.push(`Last ${o.airline} flight that gets there in time: nothing to rebook onto`);
    else if (backups === 1) reasons.push("Only one later flight to rebook onto");
    if (slack >= 0 && slack < 90) reasons.push(`Lands ${Math.round(slack)} minutes before you need to be there`);
  }
  const level = deadline ? (miss >= 0.03 ? "high" : miss >= 0.012 ? "medium" : "low") : disrupt >= 0.08 ? "high" : disrupt >= 0.04 ? "medium" : "low";
  const pct = (x: number) => Math.round(x * 1000) / 10;
  return { disruptPct: pct(disrupt), missPct: pct(miss), backups, otherBackups, level, reasons };
}

/** Dollars of risk for ranking: missing an interview costs far more than the fare; a disruption costs an evening. */
export const MISSED_INTERVIEW_COST = 3000;
export const DISRUPTION_COST = 150;
export const riskCost = (r: OfferRisk) => (r.missPct / 100) * MISSED_INTERVIEW_COST + (r.disruptPct / 100) * DISRUPTION_COST;

export const RISK_LABEL: Record<OfferRisk["level"], string> = { low: "Low risk", medium: "Some risk", high: "Risky" };

/** What actually lowers the odds of being bumped or stranded. */
export const BUMP_TIPS = [
  "Pick a seat when you book. Basic economy and passengers without a seat are bumped first.",
  "Check in as soon as check-in opens (24 hours out). Late check-ins are next in line.",
  "Fly the day before, or take an earlier flight than you need, so a cancellation leaves later ones to switch to.",
  "Avoid the last flight of the day and connections under an hour when the interview is the next morning.",
  "If you're bumped involuntarily, the airline owes you cash compensation (up to four times the one-way fare, to a cap set by the DOT) and a seat on its next flight.",
];
