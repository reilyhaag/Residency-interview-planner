import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { IDLE_RESET_MS, INTERRUPTED, UNANSWERED_CARD, freshMessages, isIdle, mergeSeen, resultsForOpenCalls } from "./transcript";

type MessageParam = Anthropic.Beta.BetaMessageParam;

const m = (id: string) => ({ id });

describe("freshMessages", () => {
  it("returns only messages after the newest one already handled", () => {
    expect(freshMessages([m("a"), m("b"), m("c")], new Set(["b"]))).toEqual([m("c")]);
  });

  it("treats older ids as handled even after they were trimmed from seen", () => {
    expect(freshMessages([m("old1"), m("old2"), m("new")], new Set(["old2"]))).toEqual([m("new")]);
  });

  it("returns everything for a new thread", () => {
    expect(freshMessages([m("a"), m("b")], new Set())).toEqual([m("a"), m("b")]);
  });
});

describe("mergeSeen", () => {
  it("unions without losing ids from either side", () => {
    expect(mergeSeen(["a", "b"], ["b", "restored-1"])).toEqual(["a", "b", "restored-1"]);
  });

  it("keeps only the newest ids past the cap", () => {
    expect(mergeSeen(["a", "b", "c"], ["d"], 2)).toEqual(["c", "d"]);
  });
});

describe("resultsForOpenCalls", () => {
  const transcript: MessageParam[] = [
    { role: "user", content: "add Dr. Lee" },
    {
      role: "assistant",
      content: [
        { type: "tool_use", id: "card", name: "confirm_doctor", input: {} },
        { type: "tool_use", id: "lookup", name: "list_my_doctors", input: {} },
      ],
    },
  ];
  const isCard = (name: string) => name.startsWith("confirm_");

  it("drops results for calls that aren't open", () => {
    const out = resultsForOpenCalls(
      transcript,
      [
        { type: "tool_result", tool_use_id: "restored-tool-x", content: "old" },
        { type: "tool_result", tool_use_id: "card", content: "saved" },
        { type: "tool_result", tool_use_id: "card", content: "duplicate" },
        { type: "tool_result", tool_use_id: "lookup", content: "[]" },
      ],
      isCard,
    );
    expect(out.map((r) => [r.tool_use_id, r.content])).toEqual([
      ["card", "saved"],
      ["lookup", "[]"],
    ]);
  });

  it("fills a skipped card and an interrupted lookup differently", () => {
    const out = resultsForOpenCalls(transcript, [], isCard);
    expect(out[0]).toEqual({ type: "tool_result", tool_use_id: "card", content: UNANSWERED_CARD });
    expect(out[1]).toEqual({ type: "tool_result", tool_use_id: "lookup", content: INTERRUPTED, is_error: true });
  });

  it("returns nothing when the last turn has no open calls", () => {
    expect(resultsForOpenCalls([{ role: "user", content: "hi" }], [{ type: "tool_result", tool_use_id: "x", content: "" }], isCard)).toEqual([]);
  });
});

describe("isIdle", () => {
  it("is idle only after the reset window", () => {
    const now = Date.now();
    expect(isIdle(now - IDLE_RESET_MS + 1000, now)).toBe(false);
    expect(isIdle(new Date(now - IDLE_RESET_MS - 1000), now)).toBe(true);
  });
});
