// Shared by the server and the browser: no server-only imports.
import type { FlightOffer } from "./types";

/**
 * How likely a flight is to go wrong: cancelled, bumped (involuntary denied boarding, rare on US airlines now:
 * well under 1 in 10,000 passengers) or a missed connection. Shown as a percentage on each flight; the only flag is
 * for airlines that cancel unusually often.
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

const minutes = (a: string, b: string) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000;
export const statsFor = (carrier: string) => CARRIER_STATS[carrier] ?? INDUSTRY;

/** Airlines that cancel at least this share of flights (percent) get flagged. */
export const HIGH_CANCEL_PCT = 3;

export type OfferRisk = {
  /** Estimated chance something goes wrong on the way: a cancellation, a bump or a missed connection. Percent. */
  disruptPct: number;
  /** An airline on this trip cancels unusually often: its name and rate, else null. */
  highCancel: { airline: string; cancelPct: number } | null;
};

/** The estimated chance one itinerary is disrupted (from each airline's rates and the connection times). */
export function offerRisk(o: Pick<FlightOffer, "airline" | "segments">): OfferRisk {
  let ok = 1; // chance nothing goes wrong
  const segs = o.segments.filter((x) => x.from && x.to);
  for (const seg of segs) {
    const st = statsFor(seg.carrier || o.airline);
    const cancel = (st.cancelPct / 100) * (isRegional(seg.aircraft) ? 1.6 : 1);
    ok *= (1 - cancel) * (1 - st.bumpsPer10k / 10_000);
  }
  for (let i = 0; i + 1 < segs.length; i++) {
    const lay = minutes(segs[i].arriveLocal, segs[i + 1].departLocal);
    if (Number.isFinite(lay)) ok *= 1 - misconnectChance(lay) * (segs[i].oftenDelayed ? 1.6 : 1);
  }
  const worst = [...new Set([o.airline, ...segs.map((x) => x.carrier)].filter(Boolean))]
    .map((c) => ({ airline: c, cancelPct: statsFor(c).cancelPct }))
    .sort((a, b) => b.cancelPct - a.cancelPct)[0];
  return {
    disruptPct: Math.round((1 - ok) * 1000) / 10,
    highCancel: worst && worst.cancelPct >= HIGH_CANCEL_PCT && CARRIER_STATS[worst.airline] ? worst : null,
  };
}

/** Dollars for ranking: a disruption costs an evening, roughly. Small next to price and time. */
export const DISRUPTION_COST = 150;
export const riskCost = (r: OfferRisk) => (r.disruptPct / 100) * DISRUPTION_COST;

/** What actually lowers the odds of being bumped or stranded. */
export const BUMP_TIPS = [
  "Pick a seat when you book. Basic economy and passengers without a seat are bumped first.",
  "Check in as soon as check-in opens (24 hours out). Late check-ins are next in line.",
  "Fly the day before when you can, and avoid the last flight of the night: a cancellation then leaves later ones to switch to.",
  "If you're bumped involuntarily, the airline owes you cash compensation (up to four times the one-way fare, to a cap set by the DOT) and a seat on its next flight.",
];
