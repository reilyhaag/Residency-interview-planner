import { revalidatePath } from "next/cache";
import { apiGetFeedback, apiSetStatus, feedbackApiAllowed, updateBody } from "@/lib/feedback-api";

// GET   /api/feedback/<id>                          one ticket
// PATCH /api/feedback/<id>  {"status": "closed"}    close it ("closed" = done; also new, planned, done, declined, open)
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  if (!(await feedbackApiAllowed(req))) return Response.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  const f = await apiGetFeedback((await params).id);
  return f ? Response.json(f, { headers: noStore }) : Response.json({ error: "Not found" }, { status: 404, headers: noStore });
}

export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await feedbackApiAllowed(req))) return Response.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Send JSON like {"status": "closed"}' }, { status: 400, headers: noStore });
  }
  const parsed = updateBody.safeParse(body);
  if (!parsed.success) return Response.json({ error: "status must be closed, open, new, planned, done or declined" }, { status: 400, headers: noStore });
  const f = await apiSetStatus((await params).id, parsed.data.status);
  if (!f) return Response.json({ error: "Not found" }, { status: 404, headers: noStore });
  revalidatePath("/feedback");
  return Response.json(f, { headers: noStore });
}
