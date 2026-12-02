/**
 * IANA time zone for a US state, for turning a program's local times into instants (Google transit schedules
 * need a real departure time). States split across zones use their most populous zone, which covers every
 * program in the seed list; the few exceptions are off by an hour at worst, only for transit lookups.
 */
const STATE_TZ: Record<string, string> = {
  CT: "America/New_York", DC: "America/New_York", DE: "America/New_York", FL: "America/New_York", GA: "America/New_York",
  IN: "America/Indiana/Indianapolis", KY: "America/New_York", MA: "America/New_York", MD: "America/New_York", ME: "America/New_York",
  MI: "America/Detroit", NC: "America/New_York", NH: "America/New_York", NJ: "America/New_York", NY: "America/New_York",
  OH: "America/New_York", PA: "America/New_York", RI: "America/New_York", SC: "America/New_York", VA: "America/New_York",
  VT: "America/New_York", WV: "America/New_York",
  AL: "America/Chicago", AR: "America/Chicago", IA: "America/Chicago", IL: "America/Chicago", KS: "America/Chicago",
  LA: "America/Chicago", MN: "America/Chicago", MO: "America/Chicago", MS: "America/Chicago", ND: "America/Chicago",
  NE: "America/Chicago", OK: "America/Chicago", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago",
  WI: "America/Chicago",
  AZ: "America/Phoenix", CO: "America/Denver", ID: "America/Boise", MT: "America/Denver", NM: "America/Denver",
  UT: "America/Denver", WY: "America/Denver",
  CA: "America/Los_Angeles", NV: "America/Los_Angeles", OR: "America/Los_Angeles", WA: "America/Los_Angeles",
  AK: "America/Anchorage", HI: "Pacific/Honolulu", PR: "America/Puerto_Rico",
};

export const tzForState = (state: string | null | undefined) => STATE_TZ[(state ?? "").toUpperCase()] ?? "America/Chicago";

/** Offset of `tz` from UTC at the given instant, in minutes (e.g. -360 for Chicago in winter). */
function offsetMinutes(tz: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2026-12-10T14:30" local to `tz` -> Date. */
export function localToInstant(local: string, tz: string): Date {
  const naive = new Date(`${local.slice(0, 16)}:00Z`);
  const first = new Date(naive.getTime() - offsetMinutes(tz, naive) * 60000);
  // Second pass settles days when DST changes between the guess and the answer.
  return new Date(naive.getTime() - offsetMinutes(tz, first) * 60000);
}
