"use server";

import type { Message } from "@ag-ui/core";
import { eq } from "drizzle-orm";
import { currentUser } from "@/auth";
import { db } from "@/db";
import { agentThreads } from "@/db/schema";
import { FRONTEND_TOOLS, OPEN_PAGE_TOOL } from "@/lib/agent/frontend-tools";
import { isIdle, mergeSeen } from "@/lib/agent/transcript";

/** Tool calls that leave something on screen; the rest only show while they run. */
const CARD_TOOLS = new Set([...Object.keys(FRONTEND_TOOLS), OPEN_PAGE_TOOL]);

type Block = {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
};
type Stored = { role: "user" | "assistant"; content: string | Block[] };

const blocksOf = (c: Stored["content"]): Block[] =>
  typeof c === "string" ? [{ type: "text", text: c }] : c;
const stripContext = (t: string) =>
  t.replace(/^<context>[\s\S]*?<\/context>\s*/, "").trim();
const resultText = (c: unknown): string =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("")
      : "";

/**
 * Rebuild the visible chat (his words, the helper's words, finished cards) from the stored Claude
 * transcript. The ids we hand out are marked as seen so the next run treats them as old history.
 * `reset` means the caller should start a fresh thread: the id belongs to someone else (or to another person's
 * records), or the conversation has sat idle for hours, so a new day starts clean and costs stay low.
 */
export async function loadConversation(
  threadId: string,
): Promise<{ messages: Message[]; reset?: boolean }> {
  const user = await currentUser();
  if (!user) return { messages: [], reset: true };
  const [row] = await db
    .select()
    .from(agentThreads)
    .where(eq(agentThreads.id, threadId));
  if (!row) return { messages: [] };
  // Someone else's thread: start fresh.
  if (row.userId && row.userId !== user.id) return { messages: [], reset: true };
  // Back after a long break: start a clean conversation (the helper starts a fresh transcript too).
  if (isIdle(row.updatedAt)) return { messages: [], reset: true };

  const transcript = row.messages as Stored[];
  const results = new Map<string, string>();
  for (const m of transcript)
    if (m.role === "user")
      for (const b of blocksOf(m.content))
        if (b.type === "tool_result" && b.tool_use_id)
          results.set(b.tool_use_id, resultText(b.content));
  for (const b of row.pendingResults as Block[])
    if (b.tool_use_id) results.set(b.tool_use_id, resultText(b.content));

  const out: Message[] = [];
  transcript.forEach((m, i) => {
    const blocks = blocksOf(m.content);
    if (m.role === "user") {
      const text = blocks
        .filter((b) => b.type === "text" && b.text)
        .map((b) => stripContext(b.text!))
        .filter(Boolean)
        .join("\n");
      // Photos he sent come back as image parts so the chat shows them again.
      const images = blocks.flatMap((b) => {
        const src = (b as { source?: { type?: string; media_type?: string; data?: string } }).source;
        return b.type === "image" && src?.type === "base64" && src.data
          ? [{ type: "image" as const, source: { type: "data" as const, value: src.data, mimeType: src.media_type ?? "image/jpeg" } }]
          : [];
      });
      if (images.length)
        out.push({ id: `restored-${i}`, role: "user", content: [...images, ...(text ? [{ type: "text" as const, text }] : [])] } as Message);
      else if (text) out.push({ id: `restored-${i}`, role: "user", content: text });
      return;
    }
    const text = blocks
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text!)
      .join("\n\n")
      .trim();
    // Cards he never answered are dropped; the server tells Claude he moved on.
    const calls = blocks.filter(
      (b) =>
        b.type === "tool_use" &&
        b.id &&
        b.name &&
        CARD_TOOLS.has(b.name) &&
        results.has(b.id),
    );
    if (!text && !calls.length) return;
    out.push({
      id: `restored-${i}`,
      role: "assistant",
      ...(text ? { content: text } : {}),
      ...(calls.length
        ? {
            toolCalls: calls.map((c) => ({
              id: c.id!,
              type: "function" as const,
              function: {
                name: c.name!,
                arguments: JSON.stringify(c.input ?? {}),
              },
            })),
          }
        : {}),
    });
    for (const c of calls)
      out.push({
        id: `restored-tool-${c.id}`,
        role: "tool",
        toolCallId: c.id!,
        content: results.get(c.id!)!,
      });
  });

  // Merge under a row lock, so a run saving at the same moment (another tab) can't drop these ids.
  const ids = out.map((m) => m.id);
  if (ids.some((id) => !row.seenIds.includes(id)))
    await db.transaction(async (tx) => {
      const [cur] = await tx
        .select({ seenIds: agentThreads.seenIds })
        .from(agentThreads)
        .where(eq(agentThreads.id, threadId))
        .for("update");
      if (cur) await tx.update(agentThreads).set({ seenIds: mergeSeen(cur.seenIds, ids) }).where(eq(agentThreads.id, threadId));
    });
  return { messages: out };
}
