import { describe, expect, it } from "vitest";
import { safeAppPath } from "./safe-path";

const o = "https://planner.example";
describe("safeAppPath", () => {
  it("allows app pages", () => {
    expect(safeAppPath("/trips/leg?key=home%3Eabc", o)).toBe("/trips/leg?key=home%3Eabc");
    expect(safeAppPath("/trips#trip-2", o)).toBe("/trips#trip-2");
    expect(safeAppPath("/", o)).toBe("/");
  });
  it("refuses anything that leaves the app", () => {
    for (const p of ["//evil.example", "/\\evil.example/login", "/\t/evil.example", "https://evil.example", "javascript:alert(1)", "/ /evil.example"])
      expect(safeAppPath(p, o)).toBeNull();
  });
  it("refuses API routes and unknown paths", () => {
    expect(safeAppPath("/api/calendar", o)).toBeNull();
    expect(safeAppPath("/login", o)).toBeNull();
  });
});
