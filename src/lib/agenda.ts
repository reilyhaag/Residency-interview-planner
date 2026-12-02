// Parses a pasted interview list ("Thu, Jan 7, 2027<TAB>Hospital for Special Surgery (HSS)") into dated rows,
// and matches each name to a program. Pure, so it's tested and shared with the browser preview.
import { slugOf } from "./fellowships";

export type AgendaRow = { line: number; raw: string; date: string | null; name: string; yearGuessed: boolean };

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};
const WEEKDAY = "(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s*";
const pad = (n: number) => n.toString().padStart(2, "0");

/** Date at the start of a line, and the rest. Accepts "Thu, Jan 7, 2027", "Sun, February 28", "1/7/2027", "2027-01-07". */
function splitDate(line: string): { y?: number; m: number; d: number; rest: string } | null {
  let m = line.match(new RegExp(`^\\s*(?:${WEEKDAY})?([a-z]{3,9})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\s*[,\\t\\-–—:|]*\\s*(.*)$`, "i"));
  if (m && MONTHS[m[1].toLowerCase()]) return { y: m[3] ? Number(m[3]) : undefined, m: MONTHS[m[1].toLowerCase()], d: Number(m[2]), rest: m[4] };
  m = line.match(new RegExp(`^\\s*(?:${WEEKDAY})?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?\\s*[,\\t\\-–—:|]*\\s*(.*)$`, "i"));
  if (m) return { y: m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : undefined, m: Number(m[1]), d: Number(m[2]), rest: m[4] };
  m = line.match(/^\s*(\d{4})-(\d{2})-(\d{2})\s*[,\t\-–—:|]*\s*(.*)$/);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), rest: m[4] };
  return null;
}

/**
 * Rows from pasted text, one per non-empty line. A date with no year takes the year of the row before it (rolling
 * into the next year when the month goes backwards), else the next time that date comes round after `today`.
 */
export function parseAgenda(text: string, today = new Date()): AgendaRow[] {
  const rows: AgendaRow[] = [];
  let lastYear: number | undefined;
  let lastMonth: number | undefined;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const p = splitDate(raw);
    if (!p || p.m < 1 || p.m > 12 || p.d < 1 || p.d > 31) {
      rows.push({ line: i + 1, raw, date: null, name: raw.trim(), yearGuessed: false });
      return;
    }
    let year = p.y;
    const guessed = year == null;
    // Day must exist in that month ("Feb 30" is not a date). Without a year, allow Feb 29 (checked below).
    const maxDay = new Date(Date.UTC(year ?? 2028, p.m, 0)).getUTCDate();
    if (p.d > maxDay) {
      rows.push({ line: i + 1, raw, date: null, name: raw.trim(), yearGuessed: false });
      return;
    }
    if (year == null) {
      if (lastYear != null) year = lastMonth != null && p.m < lastMonth ? lastYear + 1 : lastYear;
      else {
        const t = today.getUTCFullYear();
        const candidate = Date.UTC(t, p.m - 1, p.d);
        year = candidate < Date.UTC(t, today.getUTCMonth(), today.getUTCDate()) ? t + 1 : t;
      }
    }
    if (p.d > new Date(Date.UTC(year, p.m, 0)).getUTCDate()) {
      // Feb 29 in a year that doesn't have one.
      rows.push({ line: i + 1, raw, date: null, name: raw.trim(), yearGuessed: false });
      return;
    }
    lastYear = year;
    lastMonth = p.m;
    const name = p.rest.replace(/\s+/g, " ").trim();
    rows.push({ line: i + 1, raw, date: `${year}-${pad(p.m)}-${pad(p.d)}`, name, yearGuessed: guessed });
  });
  return rows;
}

// ---------- Matching names to programs ----------
export type MatchableProgram = { id: string; name: string; hospital: string | null; city: string; state: string };
export type Match =
  | { kind: "matched"; programId: string; score: number; alternatives: string[] }
  | { kind: "choose"; candidates: string[] }
  | { kind: "none" };

/** What applicants actually call programs. Keys are normalized names; values are program slugs (lib/fellowships.ts). */
const ALIASES: Record<string, string> = {
  hss: "hss",
  "hospital for special surgery": "hss",
  pitt: "pitt",
  upmc: "pitt",
  "university of pittsburgh": "pitt",
  ucsf: "ucsf",
  "uc san francisco": "ucsf",
  ucla: "ucla",
  usc: "usc",
  "university of southern california": "usc",
  uchicago: "uchicago",
  "university of chicago": "uchicago",
  "the university of chicago": "uchicago",
  "u chicago": "uchicago",
  "new mexico": "unm",
  unm: "unm",
  umass: "umass",
  bu: "bu",
  "boston university": "bu",
  "boston children s hospital harvard": "bch",
  "boston children s": "bch",
  bch: "bch",
  harvard: "mgh",
  "mass general": "mgh",
  mgh: "mgh",
  michigan: "michigan",
  "u michigan": "michigan",
  "university of michigan": "michigan",
  wisconsin: "wisconsin",
  "uw madison": "wisconsin",
  "uw health": "wisconsin",
  utah: "utah",
  "university of utah": "utah",
  duke: "duke",
  brown: "brown",
  stanford: "stanford",
  columbia: "columbia",
  cedars: "cedars",
  "cedars sinai": "cedars",
  "kerlan jobe": "cedars",
  hoag: "hoag",
  "kaiser oc": "kaiser-oc",
  "kaiser orange county": "kaiser-oc",
  "kaiser irvine": "kaiser-oc",
  "kaiser permanente irvine": "kaiser-oc",
  "kaiser permanente orange county": "kaiser-oc",
  "kaiser san diego": "kaiser-sd",
  "kaiser sd": "kaiser-sd",
  "kaiser permanente san diego": "kaiser-sd",
  "wash u": "washu",
  washu: "washu",
  penn: "penn",
  upenn: "penn",
  jefferson: "rothman",
  rothman: "rothman",
  hopkins: "hopkins",
  jhu: "hopkins",
  mayo: "mayo",
  nyu: "nyu",
  "lenox hill": "lenox-hill",
  ohsu: "ohsu",
  utsw: "utsw",
  "ut southwestern": "utsw",
  vandy: "vanderbilt",
  vanderbilt: "vanderbilt",
  emory: "emory",
  uw: "uw",
  "university of washington": "uw",
  steadman: "steadman",
  "steadman philippon": "steadman",
  vail: "steadman",
  asmi: "asmi",
  andrews: "asmi",
  "andrews institute": "andrews-fl",
  "american sports medicine institute": "asmi",
  "cleveland clinic": "cleveland-clinic",
  rush: "rush",
  "midwest orthopaedics at rush": "rush",
  scripps: "scripps",
  scoi: "scoi",
  orthocarolina: "orthocarolina",
  hughston: "hughston",
  "henry ford": "henry-ford",
  "houston methodist": "houston-methodist",
  "union memorial": "union-memorial",
  georgetown: "georgetown",
  "ohio state": "ohio-state",
  osu: "ohio-state",
  brigham: "bwh",
  bwh: "bwh",
  "brigham and women s": "bwh",
  "new england baptist": "nebh",
  nebh: "nebh",
  buffalo: "buffalo",
  "university at buffalo": "buffalo",
  urmc: "rochester",
  "university of rochester": "rochester",
  "strong memorial": "rochester",
  montefiore: "montefiore",
  einstein: "montefiore",
  "montefiore einstein": "montefiore",
  mskcc: "mskcc",
  "memorial sloan kettering": "mskcc",
  "sloan kettering": "mskcc",
  "philadelphia hand": "phila-hand",
  "philadelphia hand to shoulder": "phila-hand",
  "philadelphia hand to shoulder center": "phila-hand",
  "penn state": "penn-state",
  hershey: "penn-state",
  york: "york",
  wellspan: "york",
  "wellspan york": "york",
  hamot: "upmc-hamot",
  "upmc hamot": "upmc-hamot",
  chop: "chop",
  "children s hospital of philadelphia": "chop",
  nemours: "nemours",
  dupont: "nemours",
  "a i dupont": "nemours",
  "shock trauma": "shock-trauma",
  "r adams cowley": "shock-trauma",
  "maryland shock trauma": "shock-trauma",
  mercy: "mercy-baltimore",
  "mercy baltimore": "mercy-baltimore",
  curtis: "union-memorial",
  "curtis national hand center": "union-memorial",
  "medstar washington": "georgetown",
  "washington hospital center": "georgetown",
  whc: "georgetown",
  "children s national": "childrens-national",
  anderson: "anderson",
  "anderson clinic": "anderson",
  vcu: "vcu",
  carilion: "carilion",
  unc: "unc",
  carolinas: "atrium-carolinas",
  "carolinas medical center": "atrium-carolinas",
  choa: "choa",
  "children s healthcare of atlanta": "choa",
  uab: "uab",
  ummc: "ummc",
  "university of mississippi": "ummc",
  "ole miss": "ummc",
  foi: "foi",
  "florida orthopaedic institute": "foi",
  "florida orthopedic institute": "foi",
  moffitt: "moffitt",
  usf: "moffitt",
  nicklaus: "nicklaus",
  campbell: "campbell",
  "campbell clinic": "campbell",
  kleinert: "kleinert",
  louisville: "louisville",
  "university of louisville": "louisville",
  leatherman: "leatherman",
  "norton leatherman": "leatherman",
  "indiana hand": "indiana-hand",
  "indiana hand to shoulder": "indiana-hand",
  ihtsc: "indiana-hand",
  iu: "iu",
  "indiana university": "iu",
  metrohealth: "metrohealth",
  stern: "stern",
  trihealth: "stern",
  "mary s stern": "stern",
  "cincinnati children s": "cchmc",
  cchmc: "cchmc",
  nationwide: "nationwide",
  "nationwide children s": "nationwide",
  "joint implant surgeons": "jis",
  jis: "jis",
  lurie: "lurie",
  "lurie children s": "lurie",
  regions: "regions",
  gillette: "gillette",
  hennepin: "hennepin",
  hcmc: "hennepin",
  "twin cities spine": "tcsc",
  tcsc: "tcsc",
  slu: "slu",
  "saint louis university": "slu",
  "st louis university": "slu",
  "children s mercy": "childrens-mercy",
  unmc: "unmc",
  nebraska: "unmc",
  uams: "uams",
  arkansas: "uams",
  "texas children s": "texas-childrens",
  "md anderson": "md-anderson",
  mdacc: "md-anderson",
  fondren: "fondren",
  utmb: "utmb",
  galveston: "utmb",
  "scottish rite": "tsrh",
  tsrh: "tsrh",
  "texas scottish rite": "tsrh",
  "texas back": "tbi",
  "texas back institute": "tbi",
  "denver health": "denver-health",
  "children s colorado": "childrens-colorado",
  "university of arizona": "arizona",
  "phoenix children s": "phoenix-childrens",
  "uc davis": "ucdavis",
  ucdavis: "ucdavis",
  "california pacific": "cpmc",
  cpmc: "cpmc",
  ucsd: "ucsd",
  "uc san diego": "ucsd",
  rady: "rady",
  "rady children s": "rady",
  chla: "chla",
  "children s hospital los angeles": "chla",
  "seattle children s": "seattle-childrens",
  harborview: "harborview",
};

const STOP = new Set(
  "the of and at for in university univ school college medicine medical center centre hospital hospitals health sciences science orthopaedic orthopaedics orthopedic orthopedics surgery program residency fellowship department dept sports institute system clinic foundation".split(
    " ",
  ),
);

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const tokens = (s: string) => normalize(s).split(" ").filter((t) => t && !STOP.has(t));

/** Parenthesized abbreviations ("(HSS)", "(UCSF)") and the rest. */
function variants(name: string): string[] {
  const out = [name];
  const paren = name.match(/\(([^)]+)\)/);
  if (paren) out.push(paren[1], name.replace(/\([^)]*\)/, ""));
  return out.map(normalize).filter(Boolean);
}

export function matchProgram(name: string, programs: MatchableProgram[]): Match {
  // Nicknames point at slugs; the programs passed in (one fellowship type, plus the person's own) give the ids.
  const bySlug = new Map(programs.map((p) => [slugOf(p.id), p.id]));
  const ids = { has: (slug: string) => bySlug.has(slug) };
  for (const v of variants(name)) {
    // As typed, then without filler words ("Columbia University" -> "columbia").
    for (const key of [v, tokens(v).join(" ")]) {
      const alias = ALIASES[key];
      if (alias && ids.has(alias)) return { kind: "matched", programId: bySlug.get(alias)!, score: 1, alternatives: [] };
    }
  }
  // A known multi-word name inside longer text ("The University of Chicago Bernard A Mitchell Hospital, 5815 S…").
  const phrases = Object.keys(ALIASES)
    .filter((k) => k.includes(" ") && ids.has(ALIASES[k]))
    .sort((a, b) => b.length - a.length);
  for (const v of variants(name)) {
    const hit = phrases.find((k) => ` ${v} `.includes(` ${k} `));
    if (hit) return { kind: "matched", programId: bySlug.get(ALIASES[hit])!, score: 0.9, alternatives: [] };
  }
  // The program's own name written out ("University of Pittsburgh" for "University of Pittsburgh (UPMC)").
  const own = programs
    .map((p) => ({ id: p.id, phrase: normalize(p.name.split(" / ")[0].replace(/\(.*?\)/g, "")) }))
    .filter((x) => x.phrase.split(" ").length >= 2)
    .sort((a, b) => b.phrase.length - a.phrase.length);
  for (const v of variants(name)) {
    const hit = own.find((x) => ` ${v} `.includes(` ${x.phrase} `));
    if (hit) return { kind: "matched", programId: hit.id, score: 0.9, alternatives: [] };
  }
  const want = new Set(variants(name).flatMap((v) => tokens(v)));
  if (!want.size) return { kind: "none" };
  const scored = programs
    .map((p) => {
      // A program's own city words don't identify it ("Kaiser San Diego" is not "Naval Medical Center San Diego").
      const place = new Set([...tokens(p.city), ...tokens(p.state)]);
      const all = [...tokens(p.name), ...tokens(p.hospital ?? ""), ...tokens(p.id.replace(/-/g, " "))];
      const distinctive = all.filter((t) => !place.has(t));
      // ...unless the name is only a place ("University of Chicago", "University of Iowa").
      const have = new Set(distinctive.length ? distinctive : all);
      const hit = [...want].filter((t) => have.has(t)).length;
      // Share of the typed words found, nudged by how specific the program's own name is.
      const score = hit / want.size - (hit ? 0.01 * Math.max(0, have.size - hit) : 0);
      return { id: p.id, score, hit };
    })
    .filter((s) => s.hit > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 0.5) return { kind: "none" };
  const close = scored.filter((s) => s.score >= scored[0].score - 0.05);
  if (close.length > 1) return { kind: "choose", candidates: close.slice(0, 4).map((s) => s.id) };
  return { kind: "matched", programId: scored[0].id, score: scored[0].score, alternatives: scored.slice(1, 3).map((s) => s.id) };
}
