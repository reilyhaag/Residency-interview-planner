import Link from "next/link";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/kit";
import { ActionForm, SubmitButton } from "@/components/form-bits";
import { createInterview } from "@/lib/actions";
import { getSeasonPlan, interviewDay, shortName, visiblePrograms } from "@/lib/data";
import { EVENT_LABEL, fmtDay, fmtHours, fmtTime, STATUS_LABEL } from "@/lib/format";
import { driveHoursFor } from "@/lib/itinerary";
import { distanceKm, kmToMiles } from "@/lib/geo";
import { ImportAgenda } from "./ImportAgenda";

export default async function InterviewsPage() {
  const user = await requireUser();
  const [s, programs] = await Promise.all([getSeasonPlan(user.id), visiblePrograms(user.id)]);
  const stops = new Map([...s.plan.trips.flatMap((t) => t.stops), ...s.plan.local].map((x) => [x.interviewId, x]));
  const home = s.profile.homeLat != null ? { lat: s.profile.homeLat, lng: s.profile.homeLng! } : null;

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Interviews</span>
      </nav>
      <h1 className="text-3xl font-normal tracking-tight">Interviews</h1>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-5 py-2.5 font-medium">Date</th>
                <th className="px-2 py-2.5 font-medium">Program</th>
                <th className="px-2 py-2.5 font-medium">Events</th>
                <th className="px-2 py-2.5 font-medium">Getting there</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => {
                const stop = stops.get(r.interview.id);
                const first = interviewDay(r.events);
                const lat = r.interview.lat ?? r.program.lat;
                const virtual = r.events.length > 0 && r.events.every((e) => !e.inPerson);
                return (
                  <tr key={r.interview.id} className="relative cursor-pointer border-t hover:bg-muted/50 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-inset">
                    <td className="px-5 py-3 whitespace-nowrap">{first ? fmtDay(first.date) : "—"}</td>
                    <td className="px-2 py-3">
                      <Link href={`/interviews/${r.interview.id}`} className="font-medium hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
                        {shortName(r.program)}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{[r.program.city, r.program.state].filter(Boolean).join(", ") || "Location not set"}</span>
                    </td>
                    <td className="px-2 py-3 text-muted-foreground">
                      {r.events.map((e) => `${e.kind === "interview" ? "Interview" : e.title || EVENT_LABEL[e.kind]}${e.kind !== "interview" && e.date !== first?.date ? ` ${fmtDay(e.date)}` : ""}${e.startTime ? ` ${fmtTime(e.startTime)}` : ""}${e.inPerson ? "" : " (virtual)"}`).join(" · ")}
                    </td>
                    <td className="px-2 py-3">
                      {virtual ? (
                        <Badge variant="quiet">Virtual</Badge>
                      ) : lat == null ? (
                        <Badge variant="warning">Set location</Badge>
                      ) : stop?.drivable && home ? (
                        <Badge variant="success">Drive</Badge>
                      ) : stop?.airport ? (
                        <Badge variant="info">Fly into {stop.airport}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-5 py-3">{STATUS_LABEL[r.interview.status]}</td>
                  </tr>
                );
              })}
              {!s.rows.length && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-muted-foreground">
                    No interviews yet. Paste your list below.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {home && s.plan.local.length > 0 && (
          <p className="border-t px-5 py-3 text-sm text-muted-foreground">
            Within {fmtHours(s.profile.maxDriveHours)} of home, so driven:{" "}
            {s.plan.local
              .map((l) => `${s.rows.find((r) => r.interview.id === l.interviewId)?.program.name.split(" / ")[0]} (${l.location ? fmtHours(driveHoursFor(kmToMiles(distanceKm(home, l.location)))) : "?"})`)
              .join(", ")}
          </p>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-medium">Add interviews</CardTitle>
          <CardDescription>Paste from a spreadsheet, an email or Thalamus: times, addresses and socials are picked up. You review everything before it saves.</CardDescription>
        </CardHeader>
        <CardContent>
          <ImportAgenda programs={programs.map((p) => ({ id: p.id, name: p.name, hospital: p.hospital, city: p.city, state: p.state }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-medium">Add one</CardTitle>
          <CardDescription>
            Not on the list? <Link href="/programs" className="underline">Find the hospital</Link> and add it from there.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={createInterview} success="Interview added" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="sm:col-span-2">
              <Field label="Program" required>
                <Select name="programId" required defaultValue="">
                  <option value="" disabled>
                    Choose a program
                  </option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.city}, {p.state}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Date" required>
              <Input type="date" name="date" required />
            </Field>
            <Field label="Starts">
              <Input type="time" name="startTime" defaultValue="07:00" />
            </Field>
            <Field label="Ends">
              <Input type="time" name="endTime" defaultValue="16:00" />
            </Field>
            <div className="flex items-center gap-4 text-sm sm:col-span-2">
              <label className="flex items-center gap-2">
                <input type="radio" name="inPerson" value="true" defaultChecked /> In person
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="inPerson" value="false" /> Virtual
              </label>
            </div>
            <div className="sm:col-span-2 lg:col-span-5">
              <SubmitButton>Add interview</SubmitButton>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
