import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { feedbackApiAllowed } from "@/lib/feedback-api";
import { getSeasonPlan, shortName } from "@/lib/data";
import { airportByCode } from "@/lib/geo";
import { roadKey, roadTrips } from "@/lib/google/maps";
import { driveBetween } from "@/lib/itinerary";

// TEMPORARY, read-only: one person's computed season plan, for support. Bearer FEEDBACK_API_TOKEN.
// GET /api/admin/plan?email=<their sign-in email>
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  if (!(await feedbackApiAllowed(req))) return Response.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  const email = new URL(req.url).searchParams.get("email")?.trim().toLowerCase();
  if (!email) return Response.json({ error: "email required" }, { status: 400, headers: noStore });
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!u) return Response.json({ error: "No such user" }, { status: 404, headers: noStore });
  const s = await getSeasonPlan(u.id);
  const p = s.profile;
  const home = p.homeLat != null && p.homeLng != null ? { lat: p.homeLat, lng: p.homeLng } : airportByCode(p.homeAirport);
  const locals = s.plan.local.filter((x) => x.location);
  const road = home ? await roadTrips(locals.map((x) => [home, x.location!] as [typeof home, typeof home])).catch(() => new Map()) : new Map();
  const drive = (loc: { lat: number; lng: number } | null) => {
    if (!home || !loc) return null;
    return driveBetween({ road: (a, b) => road.get(roadKey(a, b)) ?? null }, home, loc);
  };
  const byId = new Map(s.rows.map((r) => [r.interview.id, r]));
  const events = (id: string) =>
    (byId.get(id)?.events ?? []).map((e) => ({ kind: e.kind, date: e.date, start: e.startTime, end: e.endTime, inPerson: e.inPerson }));
  return Response.json(
    {
      home: { airport: p.homeAirport, address: p.homeAddress, maxDriveHours: p.maxDriveHours },
      interviews: s.rows.map((r) => ({ id: r.interview.id, program: shortName(r.program), city: r.program.city, state: r.program.state, status: r.interview.status, hotelNightBefore: r.interview.hotelNightBefore, events: events(r.interview.id) })),
      trips: s.plan.trips.map((t) => ({
        index: t.index,
        start: t.start,
        end: t.end,
        stops: t.stops.map((x) => ({ id: x.interviewId, program: x.programName, firstDate: x.firstDate, lastDate: x.lastDate, mustArriveBy: x.mustArriveBy })),
        legs: t.legs.map((l) => ({ key: l.key, mode: l.mode, date: l.date, from: l.fromLabel, to: l.toLabel, fromAirport: l.fromAirport, toAirport: l.toAirport, driveHours: l.driveHours, miles: l.miles, picked: s.picks.has(l.key) })),
      })),
      drivesFromHome: s.plan.local.map((x) => ({ id: x.interviewId, program: x.programName, firstDate: x.firstDate, mustArriveBy: x.mustArriveBy, hotelNightBefore: x.hotelNightBefore, drive: drive(x.location) })),
      stays: s.stays.map((x) => ({ ...x, picked: s.hotelPicks.get(x.key)?.hotel.name ?? null })),
      unplaced: s.plan.unplaced.map((x) => x.programName),
    },
    { headers: noStore },
  );
}
