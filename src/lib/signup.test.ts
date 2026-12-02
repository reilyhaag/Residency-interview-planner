import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));
const { isAdmin, normalizeEmail, signInAllowed } = await import("./signup");

describe("sign-in rules", () => {
  it("lets in admins, existing accounts and invited people only", () => {
    expect(signInAllowed({ admin: true, hasAccount: false, invited: false })).toBe(true);
    expect(signInAllowed({ admin: false, hasAccount: true, invited: false })).toBe(true);
    expect(signInAllowed({ admin: false, hasAccount: false, invited: true })).toBe(true);
    expect(signInAllowed({ admin: false, hasAccount: false, invited: false })).toBe(false);
  });
  it("matches admin emails without case or spaces", () => {
    expect(isAdmin(" Owner@Example.com", "owner@example.com, second@example.com")).toBe(true);
    expect(isAdmin("someone@example.com", "owner@example.com")).toBe(false);
    expect(isAdmin("someone@example.com", undefined)).toBe(false);
    expect(normalizeEmail("  A@B.COM ")).toBe("a@b.com");
  });
});
