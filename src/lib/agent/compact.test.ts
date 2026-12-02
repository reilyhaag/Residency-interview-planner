import { describe, expect, it } from "vitest";
import { compactJson } from "./compact";

describe("compactJson", () => {
  it("keeps an empty result as a whole", () => {
    expect(compactJson([])).toBe("[]");
    expect(compactJson({})).toBe("{}");
    expect(compactJson(null)).toBe("null");
    expect(compactJson(undefined)).toBe("null");
  });

  it("drops empty nested fields but keeps false and zero", () => {
    expect(compactJson({ a: null, b: "", c: [], d: false, e: 0, f: "x", g: [{ h: null, i: 1 }] })).toBe(
      '{"d":false,"e":0,"f":"x","g":[{"i":1}]}',
    );
  });
});
