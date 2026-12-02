import { sql } from "drizzle-orm";
import { db } from "@/db";

// Railway healthcheck: 200 when the app can reach Postgres, 503 when it can't. Public, so it says nothing else.
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 3000;

export async function GET() {
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => setTimeout(() => reject(new Error("database ping timed out")), TIMEOUT_MS)),
    ]);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[health] database check failed:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
