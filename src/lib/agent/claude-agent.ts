import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import {
  EventType,
  type BaseEvent,
  type Message,
  type RunAgentInput,
} from "@ag-ui/core";
import { and, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agentThreads } from "@/db/schema";
import { SYSTEM_PROMPT } from "./prompt";
import { STALE_AFTER_MS } from "./limits";
import { compactJson } from "./compact";
import { serverTools } from "./server-tools";
import { HelperError, type HelperErrorCode } from "./errors";
import { spend, UsageLimitError } from "@/lib/usage";
import { THREAD_RETENTION_DAYS, freshMessages, mergeSeen, resultsForOpenCalls, trimImages } from "./transcript";
import type { AgentUser } from "./server-tools";

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentParam = Anthropic.Beta.BetaContentBlockParam;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

// Opus 5.5 by default; AGENT_MODEL can pick another (claude-sonnet-5-5 or claude-haiku-5-5 cost less).
const MODEL = process.env.AGENT_MODEL || "claude-opus-5-5";
// Haiku 5.5 only takes the basic web tools and has no server-side refusal fallback.
const IS_HAIKU = MODEL.startsWith("claude-haiku");

// Per-run limits. A step is one model call that ends in tool calls; pause_turn continuations of a long web
// search have their own small allowance. Replies are two short sentences, so 16K per call is plenty, and the
// run as a whole stops calling tools once it has written RUN_OUTPUT_BUDGET tokens.
const MAX_STEPS = 12;
const MAX_PAUSES = 4;
const MAX_TOKENS = 16_000;
const RUN_OUTPUT_BUDGET = 64_000;
// Server-side compaction summarizes older turns once a request reaches this size, so a long conversation
// stops growing in cost and never hits the context limit.
const COMPACT_AT_TOKENS = 80_000;
const COMPACT_INSTRUCTIONS =
  "Summarize this conversation for the helper to carry on. Keep: what they asked for and what is still to do, " +
  "which interviews, trips and legs came up (with their ids and leg keys), which flights were proposed and whether " +
  "they picked them, card conclusions, and facts found by lookups that may matter again. Drop raw search results.";
// 1-hour cache: runs often resume after they've read a card or compared flights, well past 5 minutes.
const CACHE = { type: "ephemeral", ttl: "1h" } as const;
const CUT_OFF_TEXT = "That took a while. Want me to keep going?";

/** Web pages are long; this is plenty for card terms, interview logistics or a hotel's location. */
const WEB_FETCH_MAX_TOKENS = 6000;

const client = new Anthropic();
/** Threads with a run in progress on this server, so a second tab can't run the same conversation at once. */
const activeRuns = new Set<string>();
/** Runs in progress per person, across their conversations: new thread ids can't be used to run many at once. */
const runsByUser = new Map<string, number>();
const MAX_RUNS_AT_ONCE = 2;

const serverToolMap = new Map(serverTools.map((t) => [t.name, t]));

function jsonSchema(schema: z.ZodType) {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    io: "input",
  }) as Record<string, unknown>;
  return rest as Anthropic.Beta.BetaTool.InputSchema;
}

function buildTools(input: RunAgentInput): Anthropic.Beta.BetaToolUnion[] {
  const custom: Anthropic.Beta.BetaTool[] = [
    ...serverTools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: jsonSchema(t.schema),
    })),
    ...input.tools
      .filter((t) => !serverToolMap.has(t.name))
      .map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: (t.parameters ?? {
          type: "object",
          properties: {},
        }) as Anthropic.Beta.BetaTool.InputSchema,
      })),
  ]
    .sort((a, b) => a.name.localeCompare(b.name)) // stable order keeps the cache and thinking binding intact
    .map((t) => ({ ...t, eager_input_streaming: true }));
  return [
    ...custom,
    {
      type: IS_HAIKU ? "web_search_20250305" : "web_search_20260209",
      name: "web_search",
      max_uses: 3,
      user_location: { type: "approximate", country: "US" },
    },
    { type: IS_HAIKU ? "web_fetch_20250910" : "web_fetch_20260209", name: "web_fetch", max_uses: 3, max_content_tokens: WEB_FETCH_MAX_TOKENS },
  ] as Anthropic.Beta.BetaToolUnion[];
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];
/** The API takes images up to 5 MB; the app shrinks photos well below this before sending. */
const MAX_IMAGE_BASE64 = 5 * 1024 * 1024;
/** Photos taken from one message; the rest are skipped. */
const MAX_IMAGES_PER_MESSAGE = 3;

/** Photos in a user message, as Claude image blocks. Anything else (or too big) is skipped. */
function imagesOf(content: Message["content"]): ContentParam[] {
  if (!Array.isArray(content)) return [];
  const out: ContentParam[] = [];
  for (const p of content as { type?: string; source?: { type?: string; value?: string; mimeType?: string } }[]) {
    if (p.type !== "image" || p.source?.type !== "data" || !p.source.value) continue;
    const mime = p.source.mimeType as ImageType;
    if (!IMAGE_TYPES.includes(mime) || p.source.value.length > MAX_IMAGE_BASE64) continue;
    out.push({ type: "image", source: { type: "base64", media_type: mime, data: p.source.value } });
    if (out.length >= MAX_IMAGES_PER_MESSAGE) break;
  }
  return out;
}

function textOf(content: Message["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => ("text" in p && typeof p.text === "string" ? p.text : ""))
      .join("");
  }
  return "";
}

function contextHeader(input: RunAgentInput) {
  const now = new Date();
  const fromClient = input.context.map((c) => `${c.description}: ${c.value}`).join("\n");
  return `<context>
Today is ${now.toISOString().slice(0, 10)} (${now.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}).
${fromClient}
</context>`;
}

type Thread = {
  updatedAt?: Date;
  messages: MessageParam[];
  seenIds: string[];
  pendingResults: ToolResult[];
  /** updated_at when we loaded it (null for a new thread): the version a save must still match. */
  version: Date | null;
};

async function loadThread(id: string, user: AgentUser): Promise<Thread> {
  const [row] = await db
    .select()
    .from(agentThreads)
    .where(eq(agentThreads.id, id));
  // A thread is tied to who started it and whose records it's about; never continue someone else's.
  if (row && row.userId && row.userId !== user.userId) throw new HelperError("fresh");
  return row
    ? {
        updatedAt: row.updatedAt,
        messages: row.messages as MessageParam[],
        seenIds: row.seenIds,
        pendingResults: row.pendingResults as ToolResult[],
        version: row.updatedAt,
      }
    : { messages: [], seenIds: [], pendingResults: [], version: null };
}

/**
 * Save the run under a row lock. If someone else saved the thread since we loaded it (another tab), theirs
 * wins and we only add the ids we've handled, so the transcript stays one consistent history. seenIds are
 * always merged, never overwritten, so a restore elsewhere can't drop ids.
 */
async function saveThread(id: string, user: AgentUser, t: Thread) {
  const now = new Date();
  const saved = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ updatedAt: agentThreads.updatedAt, seenIds: agentThreads.seenIds })
      .from(agentThreads)
      .where(eq(agentThreads.id, id))
      .for("update");
    const seenIds = mergeSeen(row?.seenIds ?? [], t.seenIds);
    if (row && (!t.version || row.updatedAt.getTime() !== t.version.getTime())) {
      await tx.update(agentThreads).set({ seenIds }).where(eq(agentThreads.id, id));
      return false;
    }
    const values = {
      id,
      userId: user.userId,
      messages: t.messages,
      seenIds,
      pendingResults: t.pendingResults,
      updatedAt: now,
    };
    await tx.insert(agentThreads).values(values).onConflictDoUpdate({ target: agentThreads.id, set: values });
    return true;
  });
  if (!saved) console.warn(`[helper] thread ${id} changed during the run; kept the other copy`);
  if (!t.version) {
    // A new conversation is a good moment to clear out this person's old ones. Everyone else's are cleared at
    // each deploy (src/db/migrate.mjs), so someone who never comes back doesn't keep theirs forever.
    const cutoff = new Date(now.getTime() - THREAD_RETENTION_DAYS * 86_400_000);
    await db
      .delete(agentThreads)
      .where(and(eq(agentThreads.userId, user.userId), lt(agentThreads.updatedAt, cutoff)))
      .catch((e) => console.error("[helper] pruning old threads failed", e));
  }
}

/** Plain code for a failed API call; the real error goes to the server log. */
function errorCode(e: unknown): HelperErrorCode {
  if (e instanceof HelperError) return e.code;
  if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.ContentTooLargeError) return "fresh";
  if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError) return "busy";
  if (e instanceof Anthropic.APIConnectionError) return "unreachable";
  // Bad or missing API key, or a model name that doesn't exist.
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError)
    return "unavailable";
  if (e instanceof Anthropic.AnthropicError) return "unavailable";
  return "generic";
}

/** Rebuild a transcript from AG-UI history when we have no stored copy (no thinking blocks; allowed by the API). */
function rebuildFromAgUi(messages: Message[]): MessageParam[] {
  const out: MessageParam[] = [];
  const push = (role: "user" | "assistant", blocks: ContentParam[]) => {
    const last = out.at(-1);
    if (last && last.role === role && Array.isArray(last.content))
      last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === "user") {
      const text = textOf(m.content);
      const images = imagesOf(m.content);
      if (text || images.length) push("user", [...images, ...(text ? [{ type: "text" as const, text }] : [])]);
    } else if (m.role === "assistant") {
      const blocks: ContentParam[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const tc of m.toolCalls ?? []) {
        let args: unknown = {};
        try {
          args = JSON.parse(tc.function.arguments || "{}");
        } catch {}
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.function.name,
          input: args,
        });
      }
      if (blocks.length) push("assistant", blocks);
    } else if (m.role === "tool") {
      push("user", [
        {
          type: "tool_result",
          tool_use_id: m.toolCallId,
          content: textOf(m.content) || "(empty)",
        },
      ]);
    }
  }
  return out;
}

export async function* runClaude(
  input: RunAgentInput,
  signal: AbortSignal,
  user: AgentUser,
): AsyncGenerator<BaseEvent> {
  // One run per conversation at a time (another tab, or a double send); the row-locked save covers other servers.
  if (activeRuns.has(input.threadId)) throw new HelperError("overlap");
  if ((runsByUser.get(user.userId) ?? 0) >= MAX_RUNS_AT_ONCE) throw new HelperError("overlap");
  try {
    await spend(user.userId, "agent_run");
  } catch (e) {
    if (e instanceof UsageLimitError) throw new HelperError("limit");
    throw e;
  }
  activeRuns.add(input.threadId);
  runsByUser.set(user.userId, (runsByUser.get(user.userId) ?? 0) + 1);
  try {
    yield* run(input, signal, user);
  } catch (e) {
    if (signal.aborted) throw e; // they closed the page or stopped it: nothing to show
    console.error("[helper] run failed", e);
    // The client turns the code into one plain sentence and the right next step.
    throw e instanceof HelperError ? e : new HelperError(errorCode(e));
  } finally {
    activeRuns.delete(input.threadId);
    const n = (runsByUser.get(user.userId) ?? 1) - 1;
    if (n > 0) runsByUser.set(user.userId, n);
    else runsByUser.delete(user.userId);
  }
}

function textEvents(delta: string, seen: Set<string>): BaseEvent[] {
  const messageId = crypto.randomUUID();
  seen.add(messageId);
  return [
    { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" } as BaseEvent,
    { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta } as BaseEvent,
    { type: EventType.TEXT_MESSAGE_END, messageId } as BaseEvent,
  ];
}

async function* run(input: RunAgentInput, signal: AbortSignal, user: AgentUser): AsyncGenerator<BaseEvent> {
  const thread = await loadThread(input.threadId, user);
  const seen = new Set(thread.seenIds);
  const fresh = freshMessages(input.messages, seen);
  if (!fresh.length) return;
  for (const m of fresh) seen.add(m.id);

  let header = contextHeader(input);
  const frontendNames = new Set(input.tools.map((t) => t.name));
  // If the API rejects this turn, don't keep it: a bad turn saved here would make every later message fail.
  const before = { messages: [...thread.messages], pendingResults: thread.pendingResults };

  // Back after a long break with a new question (not answering a card): start a fresh transcript.
  const stale = thread.updatedAt && Date.now() - thread.updatedAt.getTime() > STALE_AFTER_MS;
  if (stale && thread.messages.length && !fresh.some((m) => m.role === "tool")) {
    thread.messages = [];
    thread.pendingResults = [];
    header = header.replace(
      "</context>",
      "Earlier conversation was set aside after a long break. If they refer to it, ask briefly or look it up again.\n</context>",
    );
  }

  if (!thread.messages.length && !stale && fresh.length < input.messages.length) {
    // We lost the stored transcript; fall back to the client's history.
    thread.messages = trimImages(rebuildFromAgUi(input.messages));
    const last = thread.messages.at(-1);
    if (last?.role === "user" && Array.isArray(last.content))
      last.content.push({ type: "text", text: header });
  } else {
    const answers: ToolResult[] = [...thread.pendingResults];
    const texts: string[] = [];
    const images: ContentParam[] = [];
    for (const m of fresh) {
      if (m.role === "tool")
        answers.push({
          type: "tool_result",
          tool_use_id: m.toolCallId,
          content: textOf(m.content) || "(empty)",
        });
      else if (m.role === "user") {
        texts.push(textOf(m.content));
        images.push(...imagesOf(m.content));
      }
    }
    // Exactly one result per open call; stray results (an old card restored in another tab) are dropped.
    const results = resultsForOpenCalls(thread.messages, answers, (name) => frontendNames.has(name));
    // Tool results first (the API requires it), then any photos, then their words with the context.
    const content: ContentParam[] = [...results, ...images];
    const userText = texts.filter(Boolean).join("\n") || (images.length ? "Here's a photo." : "");
    if (userText)
      content.push({ type: "text", text: `${header}\n\n${userText}` });
    if (!content.length) return;
    thread.messages.push({ role: "user", content });
    trimImages(thread.messages);
  }
  thread.pendingResults = [];

  const tools = buildTools(input);

  let step = 0;
  let pauses = 0;
  let outputTokens = 0;
  let finished = false;
  try {
    while (step < MAX_STEPS) {
      // Last call of the run: no more tools, so it always ends with a sentence for them.
      const wrapUp = step === MAX_STEPS - 1 || pauses > MAX_PAUSES || outputTokens >= RUN_OUTPUT_BUDGET;
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: MAX_TOKENS,
          system: [
            {
              type: "text",
              text: SYSTEM_PROMPT,
              cache_control: CACHE,
            },
          ],
          tools,
          ...(wrapUp ? { tool_choice: { type: "none" as const } } : {}),
          messages: thread.messages,
          thinking: {
            type: "adaptive",
            block_binding: { prefix_mismatch_behavior: "drop_block" },
          },
          output_config: { effort: "medium" },
          cache_control: CACHE,
          context_management: {
            edits: [
              {
                type: "compact_20260112",
                trigger: { type: "input_tokens", value: COMPACT_AT_TOKENS },
                instructions: COMPACT_INSTRUCTIONS,
              },
            ],
          },
          betas: [
            "thinking-binding-controls-2026-08-01",
            "compact-2026-01-12",
            ...(IS_HAIKU ? [] : ["server-side-fallback-2026-07-01" as const]),
          ],
          ...(IS_HAIKU ? {} : { fallbacks: "default" as const }),
        },
        { signal },
      );

      // Map Claude's streamed content blocks to AG-UI events.
      const blocks = new Map<number, { kind: "text" | "tool"; id: string }>();
      let parentId: string | undefined;
      for await (const ev of stream) {
        if (ev.type === "content_block_start") {
          const b = ev.content_block;
          if (b.type === "text") {
            const id = crypto.randomUUID();
            parentId = id;
            seen.add(id);
            blocks.set(ev.index, { kind: "text", id });
            yield {
              type: EventType.TEXT_MESSAGE_START,
              messageId: id,
              role: "assistant",
            } as BaseEvent;
            if (b.text)
              yield {
                type: EventType.TEXT_MESSAGE_CONTENT,
                messageId: id,
                delta: b.text,
              } as BaseEvent;
          } else if (b.type === "tool_use" || b.type === "server_tool_use") {
            if (!parentId) {
              parentId = crypto.randomUUID();
              seen.add(parentId);
            }
            blocks.set(ev.index, { kind: "tool", id: b.id });
            yield {
              type: EventType.TOOL_CALL_START,
              toolCallId: b.id,
              toolCallName: b.name,
              parentMessageId: parentId,
            } as BaseEvent;
          } else if (
            b.type.endsWith("_tool_result") && "tool_use_id" in b
          ) {
            const messageId = crypto.randomUUID();
            seen.add(messageId);
            yield {
              type: EventType.TOOL_CALL_RESULT,
              messageId,
              toolCallId: b.tool_use_id,
              role: "tool",
              content: "done",
            } as BaseEvent;
          }
        } else if (ev.type === "content_block_delta") {
          const target = blocks.get(ev.index);
          if (!target) continue;
          if (ev.delta.type === "text_delta" && ev.delta.text) {
            yield {
              type: EventType.TEXT_MESSAGE_CONTENT,
              messageId: target.id,
              delta: ev.delta.text,
            } as BaseEvent;
          } else if (
            ev.delta.type === "input_json_delta" &&
            ev.delta.partial_json
          ) {
            yield {
              type: EventType.TOOL_CALL_ARGS,
              toolCallId: target.id,
              delta: ev.delta.partial_json,
            } as BaseEvent;
          }
        } else if (ev.type === "content_block_stop") {
          const target = blocks.get(ev.index);
          if (target?.kind === "text")
            yield {
              type: EventType.TEXT_MESSAGE_END,
              messageId: target.id,
            } as BaseEvent;
          if (target?.kind === "tool")
            yield {
              type: EventType.TOOL_CALL_END,
              toolCallId: target.id,
            } as BaseEvent;
        }
      }

      const final = await stream.finalMessage();
      // Keep Claude's exact output (incl. thinking and compaction blocks) so the next request is a pure append.
      thread.messages.push({
        role: "assistant",
        content: final.content as unknown as ContentParam[],
      });
      const u = final.usage;
      outputTokens += u.output_tokens;
      console.info(
        `[helper] step ${step} ${final.stop_reason}: in ${u.input_tokens}, cache read ${u.cache_read_input_tokens ?? 0}, cache write ${u.cache_creation_input_tokens ?? 0}, out ${u.output_tokens}`,
      );

      // A long web search pauses; continuing it gets its own allowance, ending with one call that can't use tools.
      if (final.stop_reason === "pause_turn") {
        if (++pauses <= MAX_PAUSES + 1) continue;
        break;
      }
      if (final.stop_reason === "refusal") {
        yield* textEvents("Sorry, I can't help with that one.", seen);
        finished = true;
        break;
      }
      if (final.stop_reason !== "tool_use") {
        finished = true;
        break;
      }

      const toolUses = final.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );
      const results: ToolResult[] = [];
      let waitingOnUser = false;
      for (const tu of toolUses) {
        const st = serverToolMap.get(tu.name);
        if (!st) {
          if (frontendNames.has(tu.name)) waitingOnUser = true;
          else
            results.push({
              type: "tool_result",
              tool_use_id: tu.id,
              content: `Unknown tool ${tu.name}`,
              is_error: true,
            });
          continue;
        }
        const parsed = st.schema.safeParse(tu.input);
        let content: string;
        let isError = false;
        if (!parsed.success) {
          content = `Invalid input: ${parsed.error.message}`;
          isError = true;
        } else {
          try {
            const out = await st.run(parsed.data, user);
            content = typeof out === "string" ? out : compactJson(out);
          } catch (e) {
            // The details are for the log; the helper only needs to know it didn't work (and why, if it's access).
            console.error(`[helper] tool ${tu.name} failed`, e);
            content = "Tool failed: something went wrong looking that up.";
            isError = true;
          }
        }
        const messageId = crypto.randomUUID();
        seen.add(messageId);
        yield {
          type: EventType.TOOL_CALL_RESULT,
          messageId,
          toolCallId: tu.id,
          role: "tool",
          content,
        } as BaseEvent;
        results.push({
          type: "tool_result",
          tool_use_id: tu.id,
          content,
          ...(isError ? { is_error: true } : {}),
        });
      }

      if (waitingOnUser) {
        // A card is on screen; the run ends here and resumes when they answer.
        thread.pendingResults = results;
        finished = true;
        break;
      }
      thread.messages.push({ role: "user", content: results });
      step++;
    }

    if (!finished) {
      // Out of steps or budget without a reply: say so, and keep it in the transcript so their next message
      // isn't taken as a cue to quietly carry on the old job.
      yield* textEvents(CUT_OFF_TEXT, seen);
      if (thread.messages.at(-1)?.role === "user")
        thread.messages.push({ role: "assistant", content: [{ type: "text", text: CUT_OFF_TEXT }] });
    }
  } catch (e) {
    if (e instanceof Anthropic.BadRequestError) {
      thread.messages = before.messages;
      thread.pendingResults = before.pendingResults;
    }
    throw e;
  } finally {
    thread.seenIds = [...seen];
    await saveThread(input.threadId, user, thread);
  }
}
