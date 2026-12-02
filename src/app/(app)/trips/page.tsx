import Link from "next/link";
import { Car } from "lucide-react";
import { requireUser } from "@/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { getSeasonPlan, shortName } from "@/lib/data";
import { seasonMapData } from "@/lib/map-data";
import { fmtHours, fmtRange } from "@/lib/format";
import { GapButton } from "./GapButton";
import { TripCard } from "./TripCard";

export default async function TripsPage() {
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const gapBefore = new Map(s.plan.gaps.map((g) => [g.interviewId, g]));
  const map = seasonMapData(s);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Trips</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-normal tracking-tight">Trips</h1>
        <p className="text-sm text-muted-foreground">
          From {s.profile.homeAirport ?? "home (not set)"} · drive anything under {fmtHours(s.profile.maxDriveHours)} ·{" "}
          <Link href="/settings" className="underline">
            change
          </Link>
        </p>
      </div>

      {!s.hasHome && (
        <Card>
          <CardContent>
            Set your <Link href="/settings" className="font-medium underline">home base</Link> to plan flights from home.
          </CardContent>
        </Card>
      )}

      <SeasonMap points={map.points} routes={map.routes} height={320} />

      {s.plan.trips.map((t) => {
        const first = t.stops[0];
        const gap = gapBefore.get(first.interviewId);
        return (
          <section key={t.index} id={`trip-${t.index + 1}`} className="scroll-mt-6 space-y-2">
            {gap && gap.freeDays > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground">
                <span>
                  {gap.freeDays} free day{gap.freeDays > 1 ? "s" : ""} before {labels.get(first.interviewId)}: {gap.stayOnRoad ? "staying on the road" : "going home"}
                  {gap.automatic ? " (automatic)" : ""}.
                </span>
                {gap.automatic ? (
                  <GapButton interviewId={first.interviewId} value={!gap.stayOnRoad} label={gap.stayOnRoad ? "Go home instead" : "Stay on the road instead"} />
                ) : (
                  <GapButton interviewId={first.interviewId} value={null} label="Back to automatic" />
                )}
              </div>
            )}
            <TripCard s={s} trip={t} labels={labels} />
          </section>
        );
      })}

      {s.plan.local.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">Drives from home</CardTitle>
          </CardHeader>
          <ul>
            {s.plan.local.map((l) => (
              <li key={l.interviewId} className="flex flex-wrap items-center gap-3 border-t px-6 py-3">
                <Car className="size-4 text-muted-foreground" aria-hidden />
                <Link href={`/interviews/${l.interviewId}`} className="font-medium hover:underline">
                  {labels.get(l.interviewId)}
                </Link>
                <span className="text-sm text-muted-foreground">{fmtRange(l.firstDate, l.lastDate)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
