import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

describe("buildCsp", () => {
  it("only runs scripts with the nonce, and blocks eval unless Google Maps needs it", () => {
    const strict = buildCsp("abc", { dev: false, googleMaps: false });
    expect(strict).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(strict).not.toContain("unsafe-eval");
    expect(strict).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(strict).toContain("object-src 'none'");
    expect(buildCsp("abc", { dev: false, googleMaps: true })).toContain("'unsafe-eval'");
  });
});
