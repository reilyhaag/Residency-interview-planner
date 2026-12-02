import { describe, expect, it } from "vitest";
import allPrograms from "@/data/fellowship-programs.json";
import { matchProgram, parseAgenda } from "./agenda";

// The app matches against one fellowship type's programs at a time; slugs repeat across types.
const programs = allPrograms.filter((p) => p.type === "sports_medicine");

const PASTED = `Thu, Jan 7, 2027	Hospital for Special Surgery (HSS)

Mon, Jan 11, 2027	University of Michigan

Sat, Jan 30, 2027	Pitt

Fri, Feb 5, 2027	Duke Sports Medicine Center
Mon, Feb 8, 2027	Brown

Wed, Feb 10, 2027	Boston Children's Hospital / Harvard
Thu, Feb 11, 2027	UMass

Fri, Feb 19, 2027	Boston University
Wed, Feb 24, 2027	UC San Francisco (UCSF)
Fri, Feb 26, 2027	Hoag Orthopedic Institute
Sat, Feb 27, 2027	Stanford University
Sun, February 28	Columbia University
Wed, Mar 3, 2027	New Mexico
Fri, Mar 5, 2027	Kaiser OC

Fri, Mar 12, 2027	University of Utah
Sat, Mar 13, 2027	Cedars-Sinai
Sun, Mar 14, 2027	USC
Mon, Mar 15, 2027	Wisconsin
Thu, Mar 18, 2027	Kaiser San Diego
Mon, Mar 22, 2027	UChicago`;

describe("parseAgenda", () => {
  const rows = parseAgenda(PASTED, new Date("2026-12-02T12:00:00Z"));
  it("reads every line with its date", () => {
    expect(rows).toHaveLength(20);
    expect(rows.every((r) => r.date)).toBe(true);
    expect(rows[0]).toMatchObject({ date: "2027-01-07", name: "Hospital for Special Surgery (HSS)", yearGuessed: false });
  });
  it("fills in a missing year from the rows around it", () => {
    expect(rows[11]).toMatchObject({ date: "2027-02-28", name: "Columbia University", yearGuessed: true });
  });
  it("handles other date formats and rolls the year forward", () => {
    const r = parseAgenda("Dec 30 - Penn\n1/4 Yale\n2027-01-09, Brown\nnot a date", new Date("2026-12-02T12:00:00Z"));
    expect(r.map((x) => [x.date, x.name])).toEqual([
      ["2026-12-30", "Penn"],
      ["2027-01-04", "Yale"],
      ["2027-01-09", "Brown"],
      [null, "not a date"],
    ]);
  });
});

describe("matchProgram", () => {
  const m = (name: string) => matchProgram(name, programs);
  it("matches the names applicants actually use", () => {
    const expected: Record<string, string> = {
      "Hospital for Special Surgery (HSS)": "sm-hss",
      "University of Michigan": "sm-michigan",
      Pitt: "sm-pitt",
      "Duke Sports Medicine Center": "sm-duke",
      Brown: "sm-brown",
      "Boston Children's Hospital / Harvard": "sm-bch",
      UMass: "sm-umass",
      "Boston University": "sm-bu",
      "UC San Francisco (UCSF)": "sm-ucsf",
      "Hoag Orthopedic Institute": "sm-hoag",
      "Stanford University": "sm-stanford",
      "Columbia University": "sm-columbia",
      "New Mexico": "sm-unm",
      "Kaiser OC": "sm-kaiser-oc",
      "University of Utah": "sm-utah",
      "Cedars-Sinai": "sm-cedars",
      USC: "sm-usc",
      Wisconsin: "sm-wisconsin",
      "Kaiser San Diego": "sm-kaiser-sd",
      UChicago: "sm-uchicago",
    };
    for (const [name, id] of Object.entries(expected)) expect([name, m(name)]).toMatchObject([name, { kind: "matched", programId: id }]);
  });
  it("says so when nothing on the list fits", () => {
    expect(m("Naval Medical Center Portsmouth").kind).toBe("none");
    // Sharing a city isn't a match.
    expect(m("Naval Medical Center San Diego").kind).toBe("none");
  });
  it("matches within another fellowship type's list", () => {
    const hand = allPrograms.filter((p) => p.type === "hand");
    expect(matchProgram("HSS", hand)).toMatchObject({ kind: "matched", programId: "hand-hss" });
    expect(matchProgram("Philadelphia Hand Center", hand)).toMatchObject({ kind: "matched", programId: "hand-phila-hand" });
  });});

describe("impossible dates", () => {
  it("doesn't turn Feb 30 or Feb 29 in a common year into a date", () => {
    const rows = parseAgenda("Feb 30, 2027 HSS\nFeb 29, 2027 Duke\nFeb 29, 2028 Utah\n4/31/2027 Pitt", new Date("2026-12-01"));
    expect(rows.map((r) => r.date)).toEqual([null, null, "2028-02-29", null]);
  });
});
