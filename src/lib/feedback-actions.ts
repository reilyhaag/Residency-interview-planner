"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireUser } from "@/auth";
import { db } from "@/db";
import { feedback } from "@/db/schema";
import { FEEDBACK_STATUS_LABELS, isFeedbackAdmin, saveFeedback, type FeedbackInput, type FeedbackStatus } from "./feedback";

export type FeedbackResult = { ok: true; id: string } | { ok: false; error: string };

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const problems = (e: ZodError) => e.issues.map((i) => i.message).join(". ");

/** The quick form on the Feedback page. */
export async function sendFeedbackForm(_prev: FeedbackResult | null, formData: FormData): Promise<FeedbackResult> {
  const user = await requireUser();
  try {
    const summary = str(formData, "summary");
    const id = await saveFeedback(
      user.id,
      {
        type: (str(formData, "type") ?? "idea") as FeedbackInput["type"],
        // The form asks for one thing; its first line becomes the title.
        title: str(formData, "title") ?? summary?.split("\n")[0].slice(0, 120) ?? "",
        summary: summary ?? "",
        problem: str(formData, "problem"),
        importance: (str(formData, "importance") ?? "would_help") as FeedbackInput["importance"],
      },
      "form",
    );
    revalidatePath("/feedback");
    return { ok: true, id };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: problems(e) };
    console.error("sendFeedbackForm failed", e);
    return { ok: false, error: "Sorry, that didn't send. Please try again." };
  }
}

/** The helper's write-up, sent when they tap Send on its card. */
export async function sendHelperFeedback(input: FeedbackInput) {
  const user = await requireUser();
  const id = await saveFeedback(user.id, input, "helper");
  revalidatePath("/feedback");
  return { id };
}

/** Admins only: mark a request planned, done or not planned. */
export async function setFeedbackStatus(id: string, status: FeedbackStatus) {
  const user = await requireUser();
  if (!isFeedbackAdmin(user.email)) throw new Error("Only admins can change feedback status");
  if (!Object.hasOwn(FEEDBACK_STATUS_LABELS, status)) throw new Error("Unknown status");
  await db.update(feedback).set({ status, updatedAt: new Date() }).where(eq(feedback.id, id));
  revalidatePath("/feedback");
}
