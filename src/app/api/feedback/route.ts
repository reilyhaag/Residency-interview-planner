import { apiListFeedback, feedbackApiAllowed, listQuery } from "@/lib/feedback-api";

// GET /api/feedback?status=open|closed|new,planned,done,declined&limit=100&before=<nextBefore from the previous page>
// Everyone's feedback, newest first. Bearer FEEDBACK_API_TOKEN, or signed in as a feedback admin.
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  if (!(await feedbackApiAllowed(req))) return Response.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  const q = listQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return Response.json({ error: q.error.issues.map((i) => i.message).join(". ") }, { status: 400, headers: noStore });
  return Response.json(await apiListFeedback(q.data), { headers: noStore });
}
