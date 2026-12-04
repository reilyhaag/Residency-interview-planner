import { requireUser, signOut } from "@/auth";
import { Sidebar, type NextUp } from "@/components/Sidebar";
import { Assistant } from "@/components/assistant/Assistant";
import { getSeasonPlan, interviewDay, shortName } from "@/lib/data";
import { legNeedsLook } from "@/lib/itinerary";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const season = await getSeasonPlan(user.id);
  const today = new Date().toISOString().slice(0, 10);
  const nextUp: NextUp[] = season.rows
    .filter((r) => r.events.some((e) => e.date >= today) && r.interview.status !== "cancelled")
    .slice(0, 4)
    .map((r) => {
      const legIn = season.legs.find((l) => l.to.kind === "stop" && l.to.interviewId === r.interview.id);
      const d = interviewDay(r.events)?.date;
      return {
        href: `/interviews/${r.interview.id}`,
        label: `${shortName(r.program)}${d ? ` · ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : ""}`,
        warn: !!legIn && legNeedsLook(legIn, season.plan.trips.flatMap((t) => t.stops), season.picks.get(legIn.key)?.offer),
      };
    });

  async function doSignOut() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <Sidebar
        email={user.email}
        homeLabel={season.profile.homeAirport ? `Home base ${season.profile.homeAirport}` : "Set your home base"}
        nextUp={nextUp}
        signOut={doSignOut}
      />
      <Assistant>
        <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 pt-5 pb-32 md:px-7">{children}</main>
      </Assistant>
    </div>
  );
}
