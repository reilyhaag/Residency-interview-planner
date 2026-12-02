// Why a helper run failed, as a short code the server sends and the client turns into plain words.
// Shared by the server (claude-agent) and the browser (Assistant), so no server-only imports here.

export type HelperErrorCode =
  | "busy" // rate limited or overloaded: try again in a minute
  | "unreachable" // couldn't reach the AI service
  | "fresh" // this conversation can't continue: start a new one
  | "overlap" // another window is already running this conversation
  | "signin" // the session expired
  | "offline" // the browser is offline
  | "unavailable" // the helper isn't set up (bad or missing API key)
  | "limit" // today's allowance of helper messages is used up
  | "generic";

/** The run's error message carries the code after this prefix, e.g. "helper:busy". */
export const HELPER_ERROR_PREFIX = "helper:";

export class HelperError extends Error {
  constructor(readonly code: HelperErrorCode) {
    super(`${HELPER_ERROR_PREFIX}${code}`);
    this.name = "HelperError";
  }
}

export const HELPER_ERROR_TEXT: Record<HelperErrorCode, string> = {
  busy: "I'm busy right now. Please try again in a minute.",
  unreachable: "I couldn't reach my service. Please try again in a minute.",
  fresh: "Something got mixed up in this conversation. Let's start fresh.",
  overlap: "I'm still working on that in another window. Please wait a moment, then try again.",
  signin: "You've been signed out. Please sign in again.",
  offline: "You're not connected to the internet. Check the connection, then try again.",
  unavailable: "The helper isn't working right now. Please try again later.",
  limit: "You've used today's helper messages. It resets tomorrow; everything else in the app still works.",
  generic: "Sorry, something went wrong on my side. Please try again.",
};

/** What the error box offers: a fresh conversation, signing in, or just trying again. */
export const HELPER_ERROR_ACTION: Partial<Record<HelperErrorCode, "fresh" | "signin">> = {
  fresh: "fresh",
  signin: "signin",
};

/**
 * The code for a failed run, from the RUN_ERROR message or the thrown error (an HTTP error carries `status`).
 * `online` is navigator.onLine.
 */
export function helperErrorCode(err: { message?: string; status?: number } | undefined, online = true): HelperErrorCode {
  if (!online) return "offline";
  const message = err?.message ?? "";
  const status = err?.status ?? Number(message.match(/^HTTP (\d{3})\b/)?.[1] ?? NaN);
  if (status === 401) return "signin";
  const code = message.startsWith(HELPER_ERROR_PREFIX) ? message.slice(HELPER_ERROR_PREFIX.length) : "";
  if (code in HELPER_ERROR_TEXT) return code as HelperErrorCode;
  if (/failed to fetch|networkerror|load failed/i.test(message)) return "offline";
  return "generic";
}
