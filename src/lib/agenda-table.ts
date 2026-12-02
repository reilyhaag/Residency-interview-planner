// Reads richer pasted interview lists: tables with columns like Date / Time / Address / Program / Social, in any
// order, with messy cells ("TBD", "none?", "puck drops at 7:00PM", Google Maps links). Pure, so it's tested and runs
// as the fallback when Claude isn't available. Claude (lib/agenda-ai.ts) produces the same AgendaItem shape.

export type AgendaEvent = {
  kind: "social" | "tour" | "second_look" | "other";
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string | null; // HH:MM
  endTime: string | null;
  inPerson: boolean;
};

export type AgendaItem = {
  line: number;
  programText: string;
  date: string | null; // interview day
  yearGuessed: boolean;
  startTime: string | null;
  endTime: string | null;
  timeZone: string | null; // as written ("EST"), for display only; times are local
  address: string | null;
  events: AgendaEvent[];
  /** Anything worth keeping that didn't fit a field ("Sports Med AM conference first", the raw social text). */
  notes: string[];
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const pad = (n: number) => n.toString().padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const EMPTY = /^(tbd|tba|n\/?a|none\??|no|-+|\?+)?$/i;

/** "[text](https://…)" -> "text"; trims stray punctuation and whitespace. */
export function cleanCell(s: string) {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .trim();
}

/** A date anywhere in the text: "Thu, Jan 7, 2027", "February 28", "March 12th", "1/7/2027", "2027-01-07". */
export function findDate(text: string, near?: string): { date: string; yearGuessed: boolean; index: number; length: number } | null {
  const t = text;
  let m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return { date: iso(+m[1], +m[2], +m[3]), yearGuessed: false, index: m.index!, length: m[0].length };
  m = t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(\d{4}))?/i);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = +m[2];
    const year = m[3] ? +m[3] : guessYear(month, near);
    return { date: iso(year, month, day), yearGuessed: !m[3], index: m.index!, length: m[0].length };
  }
  m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) {
    const year = m[3] ? +(m[3].length === 2 ? `20${m[3]}` : m[3]) : guessYear(+m[1], near);
    return { date: iso(year, +m[1], +m[2]), yearGuessed: !m[3], index: m.index!, length: m[0].length };
  }
  return null;
}

/** Year for a date written without one: the year of a nearby date, rolling over for Dec/Jan; else the coming season. */
function guessYear(month: number, near?: string) {
  if (near) {
    const ny = +near.slice(0, 4);
    const nm = +near.slice(5, 7);
    if (month - nm > 6) return ny - 1;
    if (nm - month > 6) return ny + 1;
    return ny;
  }
  const now = new Date();
  return month >= now.getUTCMonth() + 1 ? now.getUTCFullYear() : now.getUTCFullYear() + 1;
}

const to24 = (h: number, m: number, mer: string | undefined) => {
  let hh = h % 12;
  if (mer?.toLowerCase().startsWith("p")) hh += 12;
  return `${pad(hh)}:${pad(m)}`;
};

/**
 * A time or range: "6:30AM EST", "6:30AM - 6:00PM", "12:00-4:00PM EST", "6:30 – 9:30 pm", "6 PM", "noon".
 * A start written without am/pm takes the end's, unless that would put it after the end (then it's morning).
 */
export function findTimes(text: string): { start: string; end: string | null; tz: string | null } | null {
  const t = text.replace(/\bnoon\b/i, "12:00 PM");
  const re = /(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?:\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?)?/gi;
  for (const m of t.matchAll(re)) {
    const hasEnd = m[4] != null;
    // A bare number ("27", "2027", "5th floor") isn't a time: need minutes or am/pm somewhere.
    if (!m[2] && !m[3] && !(hasEnd && (m[5] || m[6]))) continue;
    const h1 = +m[1];
    const min1 = +(m[2] ?? 0);
    if (h1 > 23 || min1 > 59) continue;
    const tz = t.slice((m.index ?? 0) + m[0].length).match(/^\s*\(?\s*([ECMP][SD]T|[ECMP]T|AKST|HST)\b/i)?.[1]?.toUpperCase() ?? null;
    if (!hasEnd) {
      if (!m[3] && h1 < 13 && !m[2]) continue;
      return { start: m[3] ? to24(h1, min1, m[3]) : `${pad(h1)}:${pad(min1)}`, end: null, tz };
    }
    const h2 = +m[4];
    const min2 = +(m[5] ?? 0);
    const end = m[6] ? to24(h2, min2, m[6]) : to24(h2, min2, m[3] ?? (h2 < 7 || h2 === 12 ? "pm" : "am"));
    let start = m[3] ? to24(h1, min1, m[3]) : to24(h1, min1, m[6]);
    if (start > end) start = to24(h1, min1, "am");
    if (!m[3] && h1 === 12) start = "12:00";
    return { start, end, tz };
  }
  return null;
}

/** The social / reception column: a dated event (maybe virtual), "the evening before", or nothing. */
export function parseSocial(cell: string, interviewDate: string | null): { event: AgendaEvent | null; note: string | null } {
  const text = cleanCell(cell);
  if (EMPTY.test(text)) return { event: null, note: null };
  const inPerson = !/\b(virtual|zoom|online|remote)\b/i.test(text);
  const title = /dinner/i.test(text) ? "Dinner" : /reception/i.test(text) ? "Reception" : /happy hour/i.test(text) ? "Happy hour" : /hockey|puck|game/i.test(text) ? "Social (game)" : inPerson ? "Social" : "Virtual social";
  let date = findDate(text, interviewDate ?? undefined)?.date ?? null;
  if (!date && interviewDate && /(evening|night|day)\s+before|eve\b|previous (evening|night)/i.test(text)) {
    const d = new Date(`${interviewDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    date = d.toISOString().slice(0, 10);
  }
  if (!date) return { event: null, note: `Social: ${text}` };
  const dm = findDate(text, interviewDate ?? undefined);
  const after = dm ? text.slice(dm.index + dm.length) : text;
  const times = findTimes(after);
  return {
    event: { kind: "social", title, date, startTime: times?.start ?? (/evening/i.test(text) ? null : null), endTime: times?.end ?? null, inPerson },
    note: `Social: ${text}`,
  };
}

type Col = "date" | "time" | "address" | "program" | "social";
// Checked in this order: "Social/Reception Date/Time" is the social column, not a time or date column.
const HEADER: [Col, RegExp][] = [
  ["social", /social|reception|dinner|pre-?interview|event/i],
  ["address", /address|location|where|venue/i],
  ["program", /program|school|institution|hospital|name/i],
  ["time", /time|hours/i],
  ["date", /^date$|^day$|interview date/i],
];

function headerColumns(cells: string[]): Col[] | null {
  const cols = cells.map((c) => HEADER.find(([, re]) => re.test(cleanCell(c)))?.[0] ?? null);
  // "ate" (a clipped "Date") or similar: the first column of a table with dates is the date.
  if (!cols[0] && cols.filter(Boolean).length >= 2) cols[0] = "date";
  return cols.filter(Boolean).length >= 2 && cols.includes("program") ? (cols as Col[]) : null;
}

const looksLikeTime = (s: string) => /^(tbd|tba)$/i.test(s) || /^\d{1,2}(:\d{2})?\s*(a\.?m|p\.?m)?\b.*(a\.?m|p\.?m|[ecmp][sd]t)/i.test(s) || /^\d{1,2}:\d{2}/.test(s);
const looksLikeSocial = (s: string) => /^(none\??|n\/a)$/i.test(s) || /social|reception|dinner|evening|virtual|^(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b/i.test(s);
const looksLikeAddress = (s: string) => /\d{2,5}\s+\w+.*\b(st|street|ave|avenue|rd|road|blvd|dr|drive|way|pl|place|terrace|ct|ln)\b|\b[A-Z]{2}\s+\d{5}\b/i.test(s);

/**
 * Parses a pasted table or list. Each row needs a date; the other cells are placed by the header when the row has
 * the same number of cells, and by what they look like otherwise (so a row missing a column still reads right).
 * `isProgram` lets the caller say whether a cell names a known program (used for rows with no program column).
 */
export function parseAgendaTable(text: string, isProgram: (s: string) => boolean = () => false): AgendaItem[] {
  const lines = text.split(/\r?\n/);
  let cols: Col[] | null = null;
  const out: AgendaItem[] = [];
  let lastDate: string | undefined;
  lines.forEach((rawLine, i) => {
    if (!rawLine.trim()) return;
    const cells = (rawLine.includes("\t") ? rawLine.split("\t") : rawLine.split(/\s{3,}|\s*\|\s*(?=\S)/)).map(cleanCell);
    if (!cols && !out.length) {
      const h = headerColumns(cells);
      if (h) {
        cols = h;
        return;
      }
    }
    const date = findDate(cells[0] ?? "", lastDate) ?? (cells.length === 1 ? findDate(rawLine, lastDate) : null);
    if (!date) return; // not an interview row
    lastDate = date.date;
    const item: AgendaItem = { line: i + 1, programText: "", date: date.date, yearGuessed: date.yearGuessed, startTime: null, endTime: null, timeZone: null, address: null, events: [], notes: [] };

    // Assign cells to columns.
    const rest = cells.slice(1);
    const assigned: Partial<Record<Col, string>> = {};
    if (cols && cells.length === cols.length) {
      rest.forEach((c, k) => {
        const col = cols![k + 1];
        if (col && col !== "date") assigned[col] = c;
      });
    } else if (rest.length === 0 && cells.length === 1) {
      // "Thu, Jan 7, 2027 HSS": a single cell, the rest of the line after the date is the program.
      assigned.program = cleanCell(cells[0].slice(date.index + date.length).replace(/^[\s,\-–—:|]+/, ""));
    } else {
      const left = [...rest];
      const take = (pred: (s: string) => boolean) => {
        const k = left.findIndex(pred);
        return k >= 0 ? left.splice(k, 1)[0] : undefined;
      };
      assigned.time = take(looksLikeTime);
      assigned.program = take((s) => isProgram(s) && !looksLikeAddress(s));
      assigned.social = take((s) => looksLikeSocial(s) && !isProgram(s));
      assigned.address = take(looksLikeAddress);
      // Whatever is left: a program if we still need one, else the address.
      if (!assigned.program) assigned.program = take((s) => !EMPTY.test(s) && !looksLikeAddress(s)) ?? undefined;
      if (!assigned.address) assigned.address = take((s) => !EMPTY.test(s));
      if (!assigned.program && assigned.address && isProgram(assigned.address)) assigned.program = assigned.address;
    }

    item.programText = assigned.program ?? "";
    if (assigned.time && !EMPTY.test(assigned.time)) {
      const t = findTimes(assigned.time);
      if (t) {
        item.startTime = t.start;
        item.endTime = t.end;
        item.timeZone = t.tz;
      }
      const extra = assigned.time.match(/\(([^)]{6,})\)/)?.[1];
      if (extra && !/^[ECMP][SD]T$/i.test(extra)) item.notes.push(extra.trim());
    }
    if (assigned.address && !EMPTY.test(assigned.address)) item.address = assigned.address.replace(/[.,]$/, "");
    if (assigned.social !== undefined) {
      const s = parseSocial(assigned.social, item.date);
      if (s.event) item.events.push(s.event);
      if (s.note) item.notes.push(s.note);
    }
    out.push(item);
  });
  return out;
}
