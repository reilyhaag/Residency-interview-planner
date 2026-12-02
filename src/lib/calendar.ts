// The season as an iCalendar file (.ics): interview events, picked flights and hotel stays, for Apple, Google or
// Outlook calendars. Pure, so it's tested. Times carry their place's time zone (TZID), so a 7 am interview in
// Boston shows at 7 am Boston time wherever the phone is.
import { airportByCode } from "./geo";
import { tzForState } from "./timezones";

export type CalendarItem =
  | { kind: "event"; uid: string; title: string; date: string; startTime?: string | null; endTime?: string | null; state: string; location?: string | null; notes?: string | null }
  | { kind: "flight"; uid: string; title: string; from: string; to: string; departLocal: string; arriveLocal: string; notes?: string | null }
  | { kind: "hotel"; uid: string; title: string; checkIn: string; checkOut: string; location?: string | null; notes?: string | null };

/** RFC 5545 text: escape backslashes, semicolons, commas and newlines. */
const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (date: string) => date.slice(0, 10).replace(/-/g, "");
const hms = (time: string) => `${time.slice(0, 2)}${time.slice(3, 5)}00`;
const local = (dateTime: string) => `${ymd(dateTime)}T${hms(dateTime.slice(11, 16))}`;
const nextDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Lines longer than 75 octets fold onto continuation lines starting with a space. */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let n = 74;
    while (new TextEncoder().encode(rest.slice(0, n)).length > 74) n--;
    out.push(rest.slice(0, n));
    rest = ` ${rest.slice(n)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

const airportTz = (code: string) => tzForState(airportByCode(code)?.state);

export function toIcs(items: CalendarItem[], stamp = new Date()): string {
  const dtstamp = `${stamp.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Interview Planner//Season//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Interview season"];
  for (const it of items) {
    lines.push("BEGIN:VEVENT", `UID:${it.uid}@interview-planner`, `DTSTAMP:${dtstamp}`, `SUMMARY:${text(it.title)}`);
    if (it.kind === "event") {
      const tz = tzForState(it.state);
      if (it.startTime) {
        lines.push(`DTSTART;TZID=${tz}:${ymd(it.date)}T${hms(it.startTime)}`);
        lines.push(`DTEND;TZID=${tz}:${ymd(it.date)}T${hms(it.endTime && it.endTime > it.startTime ? it.endTime : it.startTime)}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${ymd(it.date)}`, `DTEND;VALUE=DATE:${ymd(nextDay(it.date))}`);
      }
      if (it.location) lines.push(`LOCATION:${text(it.location)}`);
    } else if (it.kind === "flight") {
      lines.push(`DTSTART;TZID=${airportTz(it.from)}:${local(it.departLocal)}`, `DTEND;TZID=${airportTz(it.to)}:${local(it.arriveLocal)}`, `LOCATION:${text(`${it.from} → ${it.to}`)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${ymd(it.checkIn)}`, `DTEND;VALUE=DATE:${ymd(it.checkOut)}`, "TRANSP:TRANSPARENT");
      if (it.location) lines.push(`LOCATION:${text(it.location)}`);
    }
    if (it.notes) lines.push(`DESCRIPTION:${text(it.notes)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
