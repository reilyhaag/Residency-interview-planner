// Pure helpers for keeping the stored Claude transcript valid and bounded. No server-only imports, so they can be tested.
import type Anthropic from "@anthropic-ai/sdk";
import { STALE_AFTER_MS } from "./limits";

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

/** How many AG-UI message ids a thread remembers. Only the newest matter (see freshMessages). */
export const MAX_SEEN_IDS = 400;
/** Photos kept in a conversation: older ones are swapped for a note, since every step re-sends them. */
export const MAX_THREAD_IMAGES = 4;
/** A conversation left this long starts over the next time they open the helper or send something. */
export const IDLE_RESET_MS = STALE_AFTER_MS;
/** Conversations untouched this long are deleted. */
export const THREAD_RETENTION_DAYS = 30;

export const isIdle = (updatedAt: Date | number, now = Date.now()) => now - new Date(updatedAt).getTime() > IDLE_RESET_MS;

/**
 * Messages the server hasn't handled yet. The client always sends its whole history in order, so anything at
 * or before the newest id we've seen is old, even if that older id has since been trimmed from `seen`.
 */
export function freshMessages<M extends { id: string }>(messages: M[], seen: ReadonlySet<string>): M[] {
  let last = -1;
  messages.forEach((m, i) => {
    if (seen.has(m.id)) last = i;
  });
  return messages.slice(last + 1).filter((m) => !seen.has(m.id));
}

/** Union of two id lists, oldest first, keeping only the newest MAX_SEEN_IDS. */
export function mergeSeen(a: readonly string[], b: readonly string[], max = MAX_SEEN_IDS): string[] {
  const out = [...new Set([...a, ...b])];
  return out.length > max ? out.slice(out.length - max) : out;
}

/** Tool calls in the last assistant turn that still need a tool_result. */
export function openToolUses(messages: MessageParam[]): { id: string; name: string }[] {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant" || typeof last.content === "string") return [];
  return last.content
    .filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === "tool_use")
    .map((b) => ({ id: b.id, name: b.name }));
}

export const UNANSWERED_CARD = "He didn't answer this card. He said something else instead.";
export const INTERRUPTED = "This was interrupted before it finished. Try again if it's still needed.";

/**
 * The tool_results for the next user turn: one per open tool call, in order. Results for calls that aren't
 * open (an old card restored in another tab, a duplicate) are dropped, since the API rejects a tool_result
 * with no matching tool_use. Calls with no result get one: cards he skipped say so; anything else was cut off.
 */
export function resultsForOpenCalls(
  messages: MessageParam[],
  results: ToolResult[],
  isCard: (name: string) => boolean,
): ToolResult[] {
  const byId = new Map<string, ToolResult>();
  for (const r of results) if (!byId.has(r.tool_use_id)) byId.set(r.tool_use_id, r);
  return openToolUses(messages).map(
    ({ id, name }) =>
      byId.get(id) ??
      (isCard(name)
        ? { type: "tool_result", tool_use_id: id, content: UNANSWERED_CARD }
        : { type: "tool_result", tool_use_id: id, content: INTERRUPTED, is_error: true }),
  );
}

/** Replaces all but the newest `keep` photos in the transcript with a short note. Mutates and returns `messages`. */
export function trimImages(messages: MessageParam[], keep = MAX_THREAD_IMAGES): MessageParam[] {
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user" || !Array.isArray(m.content)) continue;
    m.content = m.content.map((b) => {
      if (b.type !== "image") return b;
      seen++;
      return seen > keep ? { type: "text" as const, text: "[An earlier photo was removed to keep the conversation small.]" } : b;
    });
  }
  return messages;
}
