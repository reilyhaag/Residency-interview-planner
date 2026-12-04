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

export const CARRIER_STATS_PERIOD = "per-airline figures not added yet";
export const CARRIER_STATS_SOURCE = "industry-wide estimates";

export const INDUSTRY: CarrierStats = { cancelPct: 1.4, bumpsPer10k: 0.3, onTimePct: 78 };

export const CARRIER_STATS: Record<string, CarrierStats> = {};

/** Regional jets and turboprops: flown by regional partners, the first flights cut when weather or crews run short. */
const REGIONAL = /\b(CRJ|Canadair|ERJ|Embraer (RJ)?1[34]5|Embraer 1[67]5|E1[4-7]\d|Q400|Dash 8|De Havilland|ATR)\b/i;
export const isRegional = (aircraft?: string) => !!aircraft && REGIONAL.test(aircraft);

/** Chance of missing a domestic connection by how long it is (minutes). */
export function misconnectChance(layoverMin: number) {
  if (layoverMin < 45) return 0.12;
  if (layoverMin < 60) return 0.07;
  if (layoverMin < 90) return 0.04;
  if (layoverMin < 120) return 0.025;
  return 0.015;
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
const statsFor = (carrier: string) => CARRIER_STATS[carrier] ?? INDUSTRY;

export type OfferRisk = {
  /** Chance something goes wrong: a cancellation, a bump, or a missed connection. Percent. */
  disruptPct: number;
  /** Chance they don't make it by the deadline: a disruption with no later flight to fall back on, or a long delay. Percent. */
  missPct: number;
  /** Later flights on the same airline from the same airport that still arrive in time: what they'd be rebooked on. */
  backups: number;
  level: "low" | "medium" | "high";
  reasons: string[];
};

/** Chance a rebooking falls through on each later flight (full, or the same weather), so more backups help less and less. */
const BACKUP_FAILS = 0.55;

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

  const backups = others.filter((x) => x !== o && x.airline === o.airline && x.from === o.from && x.departLocal > o.departLocal && (!deadline || x.arriveLocal <= deadline)).length;

  let miss = 0;
  if (deadline) {
    const slack = minutes(o.arriveLocal, deadline);
    const late = lateChance(slack, statsFor(o.airline).onTimePct) * (segs.some((x) => x.oftenDelayed) ? 1.6 : 1);
    miss = disrupt * BACKUP_FAILS ** backups + late * (1 - disrupt);
    if (backups === 0) reasons.push(`Last ${o.airline} flight that gets there in time: nothing to rebook onto`);
    else if (backups === 1) reasons.push("Only one later flight to rebook onto");
    if (slack < 90 && Number.isFinite(slack)) reasons.push(`Lands ${Math.round(slack)} minutes before you need to be there`);
  }
  const level = deadline ? (miss >= 0.03 ? "high" : miss >= 0.012 ? "medium" : "low") : disrupt >= 0.08 ? "high" : disrupt >= 0.04 ? "medium" : "low";
  const pct = (x: number) => Math.round(x * 1000) / 10;
  return { disruptPct: pct(disrupt), missPct: pct(miss), backups, level, reasons };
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
  "If you're bumped involuntarily, the airline owes you cash compensation (up to $1,075 on domestic flights) and a seat on its next flight.",
];
