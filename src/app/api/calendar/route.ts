import { currentUser } from "@/auth";
import { getSeasonPlan, shortName } from "@/lib/data";
import { toIcs, type CalendarItem } from "@/lib/calendar";
import { EVENT_LABEL } from "@/lib/format";

// The signed-in person's season as an .ics download: interview events, picked flights, hotel stays.
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const s = await getSeasonPlan(user.id);
  const items: CalendarItem[] = [];
  const names = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));

  for (const r of s.rows) {
    if (r.interview.status === "cancelled") continue;
    for (const e of r.events)
      items.push({
        kind: "event",
        uid: `event-${e.id}`,
        title: `${shortName(r.program)}: ${e.title || EVENT_LABEL[e.kind]}${e.inPerson ? "" : " (virtual)"}`,
        date: e.date,
        startTime: e.startTime,
        endTime: e.endTime,
        state: r.program.state,
        location: e.location || r.interview.address || r.program.address || `${r.program.hospital ?? r.program.name}, ${r.program.city}, ${r.program.state}`,
        notes: r.interview.notes,
      });
  }
  for (const leg of s.legs) {
    const p = s.picks.get(leg.key);
    if (!p) continue;
    items.push({
      kind: "flight",
      uid: `flight-${p.id}`,
      title: `✈ ${p.offer.airlineName} ${p.offer.segments.map((x) => x.flightNumber).join(" + ")} ${p.offer.from}→${p.offer.to}${p.status === "booked" ? "" : " (not booked yet)"}`,
      from: p.offer.from,
      to: p.offer.to,
      departLocal: p.offer.departLocal,
      arriveLocal: p.offer.arriveLocal,
      notes: `${leg.fromLabel} → ${leg.toLabel}`,
    });
  }
  for (const stay of s.stays) {
    const h = s.hotelPicks.get(stay.key);
    items.push({
      kind: "hotel",
      uid: `stay-${stay.key}`,
      title: `🛏 ${h ? h.hotel.name : "Hotel (not picked yet)"}: ${names.get(stay.interviewId) ?? ""}${h && h.status !== "booked" ? " (not booked yet)" : ""}`,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      location: h?.hotel.name ?? null,
    });
  }
  return new Response(toIcs(items), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="interview-season.ics"',
      "Cache-Control": "no-store",
    },
  });
}
