import { describe, expect, it } from "vitest";
import allPrograms from "@/data/fellowship-programs.json";
import { matchProgram } from "./agenda";
import { cleanCell, findTimes, parseAgendaTable, parseSocial } from "./agenda-table";

// The app matches against one fellowship type's programs at a time; slugs repeat across types.
const programs = allPrograms.filter((p) => p.type === "sports_medicine");

// The schedule exactly as pasted from a spreadsheet (tabs between cells, Gmail's Google Maps links, a clipped header).
const PASTE = [
  "ate\tTime\tAddress\tProgram\tSocial/Reception Date/Time",
  "Thu, Jan 7, 2027\t6:30AM EST\t[535 E 70th Street, New York, NY 10021](https://www.google.com/maps/search/535+E+70th+Street,+New+York,+NY+10021?entry=gmail&source=g)\tHospital for Special Surgery (HSS)\tWednesday, January 6, 6:00PM EST",
  "Mon, Jan 11, 2027\tTBD\tTBD\tUniversity of Michigan\tSunday, January 10",
  "Sat, Jan 30, 2027\tTBD\tUPMC Rooney Sports Complex [3200 S Water St. Pittsburgh, PA 15203](https://www.google.com/maps/search/3200?entry=gmail).\tUniversity of Pittsburgh\tFriday, January 29, puck drops at 7:00PM EST",
  "Fri, Feb 5, 2027\t6:30AM - 6:00PM\tTBD\tDuke Sports Medicine Center\tThursday, February 4, 2027, at 6:00 PM",
  "Mon, Feb 8, 2027\t6:00AM-11:30AM EST\t[1 Kettle Point Avenue, East Providence, RI 02915](https://maps)\tBrown\tnone?",
  "Wed, Feb 10, 2027\t7:00AM - 1:00PM EST\tBoston Children's Hospital\tBoston Children's Hospital / Harvard\tTuesday, February 9, 2027 at 6:00PM",
  "Thu, Feb 11, 2027\t12:00-4:00PM EST\tTBD\tUMass\tvirtual social Wednesday, February 10, 2027, 8:00PM EST",
  "Wed, Feb 24, 2027\t7:00AM - 4:00PM PST\t1500 Owens St., San Francisco CA, 94158\tUC San Francisco (UCSF)\t Tuesday, February 23, 2027, from 6:00-9:00 PM.",
  'Fri, Feb 26, 2027\t7:00AM - 4:00PM PST\tTBD\tHoag Orthopedic Institute\t"social hour the evening before your interview"',
  "Sat, Feb 27, 2027\t7:00AM - 5:00PM PST\tTBD\tStanford University\tSaturday, February 27 6:00-8:00PM PST ",
  "Sun, February 28\t7:00AM EST\tNewYork-Presbyterian/Columbia University Irving Medical Center - [622 West 168th Street](https://maps) (between Broadway and Ft. Washington Avenues), PH 11th floor - Carroll Conference Room - New York, NY 10032\tColumbia University\tSaturday, February 27, 2027 | 6:30 – 9:30 pm",
  "Wed, Mar 3, 2027\t6:45AM (Sports Med AM Conference, then program intro and interviews)\tNew Mexico\tTuesday, March 2,  6:00 PM - 8:00 PM.",
  "Fri, Mar 5, 2027\t7:00AM-2:00PM PST\tKaiser Permanente Irvine Medical Center \tKaiser OC\t",
  "Fri, Mar 12, 2027\t8:00AM-12:00PM MDT\tTBD\tUniversity of Utah\tFriday, March 12th at 6:00 PM (MDT).",
  "Sat, Mar 13, 2027\t7:00AM-3:00PM PST\t[6801 Park Terrace, Los Angeles, CA](https://maps) on the 5th floor.\tCedars-Sinai\tSaturday March 13, 4:00-6:00PM PST",
  "Sun, Mar 14, 2027\tTBD\tTBD\tUSC\tTBD",
  "Mon, Mar 15, 2027\t7:45AM - 3:00PM CST\tUW Health East Madison Hospital \tWisconsin\tSunday evening, March 14 (6:00 pm CST)",
  "Thu, Mar 18, 2027\t7:00AM-10:00AM PST\tTBD\tKaiser San Diego\tnone?",
  "Mon, Mar 22, 2027\t6:45AM - 1:00PM CST\tThe University of Chicago Bernard A Mitchell Hospital, 5815 S. Maryland Avenue, Chicago, IL 60637. Room E-303",
].join("\n");

const isProgram = (s: string) => matchProgram(s, programs).kind === "matched";

describe("cells", () => {
  it("drops Google Maps link markup", () => {
    expect(cleanCell("[535 E 70th Street, New York, NY 10021](https://www.google.com/maps/x)")).toBe("535 E 70th Street, New York, NY 10021");
  });
  it("reads times and ranges", () => {
    expect(findTimes("6:30AM EST")).toEqual({ start: "06:30", end: null, tz: "EST" });
    expect(findTimes("6:30AM - 6:00PM")).toEqual({ start: "06:30", end: "18:00", tz: null });
    expect(findTimes("12:00-4:00PM EST")).toEqual({ start: "12:00", end: "16:00", tz: "EST" });
    expect(findTimes("6:30 – 9:30 pm")).toEqual({ start: "18:30", end: "21:30", tz: null });
    expect(findTimes("on the 5th floor")).toBeNull();
  });
  it("reads socials, including virtual and relative ones", () => {
    expect(parseSocial("virtual social Wednesday, February 10, 2027, 8:00PM EST", "2027-02-11").event).toMatchObject({ date: "2027-02-10", startTime: "20:00", inPerson: false });
    expect(parseSocial('"social hour the evening before your interview"', "2027-02-26").event).toMatchObject({ date: "2027-02-25", startTime: null });
    expect(parseSocial("none?", "2027-02-08").event).toBeNull();
    expect(parseSocial("Friday, January 29, puck drops at 7:00PM EST", "2027-01-30").event).toMatchObject({ date: "2027-01-29", startTime: "19:00", title: "Social (game)" });
  });
});

describe("parseAgendaTable on a real schedule", () => {
  const rows = parseAgendaTable(PASTE, isProgram);
  const by = (name: string) => rows.find((r) => r.programText.includes(name))!;

  it("finds every interview", () => {
    expect(rows).toHaveLength(19);
  });
  it("fills times, addresses and socials", () => {
    expect(by("Special Surgery")).toMatchObject({ date: "2027-01-07", startTime: "06:30", address: "535 E 70th Street, New York, NY 10021" });
    expect(by("Special Surgery").events[0]).toMatchObject({ date: "2027-01-06", startTime: "18:00", inPerson: true });
    expect(by("Michigan")).toMatchObject({ startTime: null, address: null });
    expect(by("Michigan").events[0]).toMatchObject({ date: "2027-01-10", startTime: null });
    expect(by("Brown")).toMatchObject({ startTime: "06:00", endTime: "11:30", address: "1 Kettle Point Avenue, East Providence, RI 02915", events: [] });
    expect(by("UMass").events[0]).toMatchObject({ inPerson: false, startTime: "20:00" });
    expect(by("Columbia")).toMatchObject({ date: "2027-02-28", startTime: "07:00" });
    expect(by("Columbia").events[0]).toMatchObject({ date: "2027-02-27", startTime: "18:30", endTime: "21:30" });
    expect(by("Kaiser OC")).toMatchObject({ address: "Kaiser Permanente Irvine Medical Center", events: [] });
  });
  it("copes with a row missing its address column", () => {
    const nm = by("New Mexico");
    expect(nm).toMatchObject({ date: "2027-03-03", startTime: "06:45", address: null });
    expect(nm.events[0]).toMatchObject({ date: "2027-03-02", startTime: "18:00", endTime: "20:00" });
    expect(nm.notes[0]).toMatch(/Sports Med AM Conference/);
  });
  it("finds the program inside the address when there's no program column", () => {
    const uc = rows.find((r) => r.date === "2027-03-22")!;
    expect(matchProgram(uc.programText, programs)).toMatchObject({ kind: "matched", programId: "sm-uchicago" });
    expect(uc).toMatchObject({ startTime: "06:45", endTime: "13:00" });
  });
  it("matches every program on the schedule", () => {
    const ids = rows.map((r) => {
      const m = matchProgram(r.programText, programs);
      return m.kind === "matched" ? m.programId : null;
    });
    // Every program on this sports medicine schedule is on the fellowship list, Hoag and both Kaisers included.
    expect(ids.filter((x) => x === null)).toHaveLength(0);
    expect(ids).toEqual(expect.arrayContaining(["sm-pitt", "sm-hoag", "sm-kaiser-oc", "sm-kaiser-sd", "sm-bch"]));
  });
});
