import { describe, expect, it } from "vitest";
import { RateLimiter, clientIp } from "./rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit within the window, then again after it", () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.take("a", 0)).toBe(true);
    expect(rl.take("a", 100)).toBe(true);
    expect(rl.take("a", 200)).toBe(false);
    expect(rl.take("b", 200)).toBe(true); // keys are separate
    expect(rl.take("a", 1000)).toBe(true); // the first hit has aged out
    expect(rl.take("a", 1050)).toBe(false);
  });
  it("doesn't count refused hits", () => {
    const rl = new RateLimiter(1, 1000);
    expect(rl.take("a", 0)).toBe(true);
    expect(rl.take("a", 900)).toBe(false);
    expect(rl.take("a", 1000)).toBe(true);
  });
  it("stays bounded with many keys", () => {
    const rl = new RateLimiter(1, 1000, 10);
    for (let i = 0; i < 100; i++) rl.take(`k${i}`, i);
    expect((rl as unknown as { hits: Map<string, number[]> }).hits.size).toBeLessThanOrEqual(10);
  });
});

describe("clientIp", () => {
  it("prefers X-Real-IP, then the last forwarded hop", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
