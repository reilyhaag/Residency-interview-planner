import { describe, expect, it } from "vitest";
import { HELPER_ERROR_TEXT, HelperError, helperErrorCode } from "./errors";

describe("helperErrorCode", () => {
  it("reads the code the server sent", () => {
    expect(helperErrorCode({ message: new HelperError("busy").message })).toBe("busy");
    expect(helperErrorCode({ message: "helper:fresh" })).toBe("fresh");
  });

  it("spots an expired session", () => {
    expect(helperErrorCode({ message: "HTTP 401: Unauthorized" })).toBe("signin");
    expect(helperErrorCode({ message: "whatever", status: 401 })).toBe("signin");
  });

  it("says offline when the browser is offline, whatever the error", () => {
    expect(helperErrorCode({ message: "helper:busy" }, false)).toBe("offline");
    expect(helperErrorCode({ message: "Failed to fetch" })).toBe("offline");
  });

  it("falls back to the general message for anything else", () => {
    expect(helperErrorCode({ message: "relation agent_threads does not exist" })).toBe("generic");
    expect(helperErrorCode({ message: "helper:nonsense" })).toBe("generic");
    expect(helperErrorCode(undefined)).toBe("generic");
  });

  it("has words for every code", () => {
    for (const text of Object.values(HELPER_ERROR_TEXT)) expect(text.length).toBeGreaterThan(0);
  });
});
