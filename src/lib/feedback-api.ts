import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { currentUser } from "@/auth";
import { db } from "@/db";
import { feedback, users } from "@/db/schema";
import { FEEDBACK_STATUS_LABELS, isFeedbackAdmin } from "./feedback";

/**
 * Who may use the feedback API: a script or agent with `Authorization: Bearer <FEEDBACK_API_TOKEN>`, or a
 * feedback admin signed in to the app (so the same URLs work from the browser).
 */
export async function feedbackApiAllowed(req: Request): Promise<boolean> {
  const token = process.env.FEEDBACK_API_TOKEN;
  const header = req.headers.get("authorization") ?? "";
  const given = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (token && token.length >= 24 && given) {
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
    return false;
  }
  const user = await currentUser();
  return !!user && isFeedbackAdmin(user.email);
}

export const STATUSES = Object.keys(FEEDBACK_STATUS_LABELS) as (keyof typeof FEEDBACK_STATUS_LABELS)[];
/** "closed" is shorthand for done; "open" for new or planned. */
const OPEN = ["new", "planned"] as const;
const CLOSED = ["done", "declined"] as const;

export const listQuery = z.object({
  status: z
    .string()
    .optional()
    .transform((s, ctx) => {
      if (!s) return undefined;
      const out = new Set<string>();
      for (const part of s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
        if (part === "open") OPEN.forEach((x) => out.add(x));
        else if (part === "closed") CLOSED.forEach((x) => out.add(x));
        else if ((STATUSES as string[]).includes(part)) out.add(part);
        else ctx.addIssue({ code: "custom", message: `Unknown status "${part}". Use ${[...STATUSES, "open", "closed"].join(", ")}.` });
      }
      return [...out] as (typeof STATUSES)[number][];
    }),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  /** Paging: pass the previous page's nextBefore ("<ISO time>~<id>"; a bare ISO time also works). */
  before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z(~[\w-]+)?$/, "Use the nextBefore from the previous page.")
    .optional(),
});

export const updateBody = z
  .object({ status: z.enum(["new", "planned", "done", "declined", "closed", "open"]) })
  .transform(({ status }) => ({ status: (status === "closed" ? "done" : status === "open" ? "new" : status) as (typeof STATUSES)[number] }));

export type ApiFeedback = ReturnType<typeof toApi>;
function toApi(f: typeof feedback.$inferSelect, author: { name: string | null; email: string | null } | undefined) {
  return {
    id: f.id,
    status: f.status,
    closed: (CLOSED as readonly string[]).includes(f.status),
    type: f.type,
    importance: f.importance,
    title: f.title,
    summary: f.summary,
    problem: f.problem,
    situation: f.situation,
    idealOutcome: f.idealOutcome,
    page: f.page,
    source: f.source,
    author: author ? { name: author.name, email: author.email } : null,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

async function authors(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = list.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, list)) : [];
  return new Map(rows.map((r) => [r.id, r]));
}

const ms = sql`date_trunc('milliseconds', ${feedback.createdAt})`;
function beforeCursor(before: string) {
  const [time, id] = before.split("~");
  // created_at is a plain timestamp stored in UTC.
  const at = new Date(time).toISOString().replace("Z", "");
  return id ? sql`(${ms}, ${feedback.id}) < (${at}::timestamp, ${id})` : sql`${ms} < ${at}::timestamp`;
}

export async function apiListFeedback(q: z.output<typeof listQuery>) {
  const rows = await db
    .select()
    .from(feedback)
    .where(and(q.status?.length ? inArray(feedback.status, q.status) : undefined, q.before ? beforeCursor(q.before) : undefined))
    // Millisecond time then id: a stable order that matches the cursor exactly (Postgres keeps microseconds, JS doesn't).
    .orderBy(sql`${ms} desc`, sql`${feedback.id} desc`)
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const people = await authors(page.map((r) => r.userId));
  return {
    feedback: page.map((f) => toApi(f, f.userId ? people.get(f.userId) : undefined)),
    nextBefore: rows.length > q.limit ? `${page.at(-1)!.createdAt.toISOString()}~${page.at(-1)!.id}` : null,
  };
}

export async function apiGetFeedback(id: string) {
  const [f] = await db.select().from(feedback).where(eq(feedback.id, id));
  if (!f) return null;
  const people = await authors([f.userId]);
  return toApi(f, f.userId ? people.get(f.userId) : undefined);
}

export async function apiSetStatus(id: string, status: (typeof STATUSES)[number]) {
  const [f] = await db.update(feedback).set({ status, updatedAt: new Date() }).where(eq(feedback.id, id)).returning({ id: feedback.id });
  return f ? apiGetFeedback(f.id) : null;
}
