import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { feedback, users, type Feedback } from "@/db/schema";
import { isAdmin } from "./signup";

export const FEEDBACK_TYPE_LABELS = { idea: "Idea", problem: "Problem", other: "Other" } as const;
export const FEEDBACK_IMPORTANCE_LABELS = { nice_to_have: "Nice to have", would_help: "Would help", important: "Important" } as const;
export const FEEDBACK_STATUS_LABELS = { new: "New", planned: "Planned", done: "Done", declined: "Not planned" } as const;
export type FeedbackStatus = keyof typeof FEEDBACK_STATUS_LABELS;

/**
 * People who read everyone's feedback and set its status: FEEDBACK_ADMIN_EMAILS (comma-separated) when set,
 * else the app's admins (ADMIN_EMAILS). Everyone else sees only what they sent.
 */
export function isFeedbackAdmin(email: string | null | undefined) {
  return isAdmin(email, process.env.FEEDBACK_ADMIN_EMAILS || process.env.ADMIN_EMAILS);
}

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).nullish().transform((v) => (v ? v : null));

/** What the form and the helper's card send. */
export const feedbackInput = z.object({
  type: z.enum(["idea", "problem", "other"]).default("idea"),
  title: text(120).min(1, "Give it a short title"),
  summary: text(4000).min(1, "Say what you'd like"),
  problem: optional(4000),
  situation: optional(4000),
  idealOutcome: optional(4000),
  importance: z.enum(["nice_to_have", "would_help", "important"]).default("would_help"),
  page: optional(500),
});
export type FeedbackInput = z.input<typeof feedbackInput>;

export async function saveFeedback(userId: string, input: FeedbackInput, source: "form" | "helper") {
  const p = feedbackInput.parse(input);
  const [row] = await db.insert(feedback).values({ ...p, userId, source }).returning({ id: feedback.id });
  return row.id;
}

export type FeedbackRow = Feedback & { authorName: string | null };

/** Newest first. Admins get everyone's (unless mine), with the sender; others get their own. */
export async function listFeedback(
  viewer: { id: string; email?: string | null },
  { limit = 200, mine = false }: { limit?: number; mine?: boolean } = {},
): Promise<FeedbackRow[]> {
  const admin = !mine && isFeedbackAdmin(viewer.email);
  const rows = await db
    .select()
    .from(feedback)
    .where(admin ? undefined : eq(feedback.userId, viewer.id))
    .orderBy(desc(feedback.createdAt))
    .limit(limit);
  const ids = [...new Set(rows.map((r) => r.userId).filter((id): id is string => !!id))];
  const people = ids.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, ids)) : [];
  const names = new Map(people.map((p) => [p.id, p.name || p.email]));
  return rows.map((r) => ({ ...r, authorName: r.userId ? (names.get(r.userId) ?? null) : null }));
}
