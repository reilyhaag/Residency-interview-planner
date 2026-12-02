/** Formatting for local dates ("YYYY-MM-DD") and times ("HH:MM" or "YYYY-MM-DDTHH:MM"). No time zones involved. */
const d = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00Z`);

export const fmtDay = (date: string) => d(date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const fmtShort = (date: string) => d(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const fmtLong = (date: string) => d(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function fmtTime(t: string | null | undefined) {
  if (!t) return "";
  const hm = t.length > 5 ? t.slice(11, 16) : t;
  const [h, m] = hm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${m.toString().padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

export function fmtRange(start: string, end: string) {
  return start === end ? fmtShort(start) : start.slice(0, 7) === end.slice(0, 7) ? `${fmtShort(start)}–${Number(end.slice(8))}` : `${fmtShort(start)} – ${fmtShort(end)}`;
}

export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function fmtHours(h: number) {
  const mins = Math.round(h * 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} m` : ""}`;
}

export const EVENT_LABEL = { interview: "Interview day", social: "Dinner / social", tour: "Tour", second_look: "Second look", other: "Event" } as const;
export const STATUS_LABEL = { invited: "Invited", scheduled: "Scheduled", waitlisted: "Waitlisted", completed: "Completed", cancelled: "Cancelled" } as const;
