import Link from "next/link";
import { notFound } from "next/navigation";
import { Trash2 } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/kit";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form-bits";
import { SeasonMap } from "@/components/map/SeasonMap";
import { addEvent, deleteEvent, deleteInterview, updateInterview } from "@/lib/actions";
import { HotelNightButton } from "../../trips/HotelNightButton";
import { getInterview, getSeasonPlan, shortName, visiblePrograms } from "@/lib/data";
import { nearbyAirports } from "@/lib/geo";
import { EVENT_LABEL, fmtDay, fmtTime, STATUS_LABEL } from "@/lib/format";

export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const [row, s, programs] = await Promise.all([getInterview(user.id, id), getSeasonPlan(user.id), visiblePrograms(user.id)]);
  if (!row) notFound();
  const { interview, program, events } = row;
  const stop = [...s.plan.trips.flatMap((t) => t.stops), ...s.plan.local].find((x) => x.interviewId === id);
  const trip = s.plan.trips.find((t) => t.stops.some((x) => x.interviewId === id));
  const localStay = trip ? undefined : s.stays.find((x) => x.interviewId === id);
  const inLeg = trip?.legs.find((l) => l.to.kind === "stop" && l.to.interviewId === id);
  const inPick = inLeg && inLeg.mode === "fly" ? s.picks.get(inLeg.key) : undefined;
  const gap = s.plan.gaps.find((g) => g.interviewId === id);
  const lat = interview.lat ?? program.lat;
  const lng = interview.lng ?? program.lng;
  const airports = lat != null && lng != null ? nearbyAirports({ lat, lng }, 4, 250) : [];
  const update = updateInterview.bind(null, id);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <Link href="/interviews">Interviews</Link> <span aria-hidden>/</span>{" "}
        <span className="text-foreground">{shortName(program)}</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {program.hospital ?? program.name} · {[program.city, program.state].filter(Boolean).join(", ") || "location not set"}
          </p>
          <h1 className="mt-1 text-3xl font-normal tracking-tight">{shortName(program)}</h1>
        </div>
        <Badge variant="quiet">{STATUS_LABEL[interview.status]}</Badge>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_34rem] space-y-5">
          <Card className="gap-0 py-0">
            <CardHeader className="py-4">
              <CardTitle className="font-medium">Events</CardTitle>
              <CardDescription>Travel is planned around the in-person ones.</CardDescription>
            </CardHeader>
            <ul>
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 border-t px-6 py-3.5">
                  <div className="w-36">
                    <p className="font-medium">{fmtDay(e.date)}</p>
                    <p className="text-sm text-muted-foreground">
                      {e.startTime ? fmtTime(e.startTime) : "Time not set"}
                      {e.endTime && ` – ${fmtTime(e.endTime)}`}
                    </p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{e.kind === "interview" ? "Interview day" : e.title || EVENT_LABEL[e.kind]}</p>
                    {e.location && <p className="text-sm text-muted-foreground">{e.location}</p>}
                  </div>
                  <Badge variant={e.inPerson ? "info" : "quiet"}>{e.inPerson ? "In person" : "Virtual"}</Badge>
                  <ConfirmButton action={deleteEvent.bind(null, e.id)} title="Remove this event?" variant="ghost" size="icon-sm" aria-label="Remove event" success="Event removed">
                    <Trash2 aria-hidden />
                  </ConfirmButton>
                </li>
              ))}
              {!events.length && <li className="border-t px-6 py-4 text-sm text-muted-foreground">No events yet.</li>}
            </ul>
            <ActionForm action={addEvent.bind(null, id)} success="Event added" className="grid gap-3 border-t bg-muted/40 px-6 py-5 sm:grid-cols-2 lg:grid-cols-4">
              <p className="font-medium sm:col-span-2 lg:col-span-4">Add an event</p>
              <Field label="Type">
                <Select name="kind" defaultValue="social">
                  {Object.entries(EVENT_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date" required>
                <Input type="date" name="date" required defaultValue={events[0]?.date} />
              </Field>
              <Field label="Starts">
                <Input type="time" name="startTime" />
              </Field>
              <Field label="Ends">
                <Input type="time" name="endTime" />
              </Field>
              <Field label="Name (optional)">
                <Input name="title" placeholder="Pre-interview dinner" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Where (optional)">
                  <Input name="location" placeholder="Restaurant or address" />
                </Field>
              </div>
              <div className="flex items-center gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" name="inPerson" value="true" defaultChecked /> In person
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="inPerson" value="false" /> Virtual
                </label>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <SubmitButton>Add event</SubmitButton>
              </div>
            </ActionForm>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm action={update} success="Saved" reset={false} className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Program" hint="Change it if the paste matched the wrong one.">
                    <Select name="programId" defaultValue={program.id}>
                      {programs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.city}, {p.state}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Status">
                  <Select name="status" defaultValue={interview.status}>
                    {Object.entries(STATUS_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Fly into" hint="Leave on Automatic to use the best nearby airport.">
                  <Select name="airport" defaultValue={interview.airport ?? ""}>
                    <option value="">Automatic{stop?.airport && !interview.airport ? ` (${stop.airport})` : ""}</option>
                    {airports.map((a) => (
                      <option key={a.iata} value={a.iata}>
                        {a.iata} · {a.name} · {Math.round(a.km * 0.62)} mi
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Where to show up" hint={`Leave blank to use ${program.hospital ?? "the program's hospital"}. Addresses are found on Google Maps.`}>
                    <Input name="address" defaultValue={interview.address ?? ""} placeholder="e.g. Duke Sports Medicine Center, Durham, NC" />
                  </Field>
                </div>
                <Field label="Coming from the interview before">
                  <Select name="continueFromPrevious" defaultValue={interview.continueFromPrevious == null ? "auto" : interview.continueFromPrevious ? "stay" : "home"}>
                    <option value="auto">Automatic{gap ? ` (${gap.stayOnRoad ? "stay on the road" : "go home"})` : ""}</option>
                    <option value="stay">Stay on the road</option>
                    <option value="home">Go home in between</option>
                  </Select>
                </Field>
                {stop?.drivable && (
                  <label className="flex items-start gap-2 text-sm sm:col-span-2">
                    <input type="checkbox" name="hotelNightBefore" defaultChecked={interview.hotelNightBefore} className="mt-1 size-4" />
                    <span>
                      Stay nearby the night before
                      <span className="block text-muted-foreground">You&apos;ll still drive there and back; this adds one hotel night to pick, for an early start.</span>
                    </span>
                  </label>
                )}
                <div className="sm:col-span-2">
                  <Field label="Notes">
                    <Textarea name="notes" defaultValue={interview.notes ?? ""} placeholder="Coordinator, dress code, what to bring" />
                  </Field>
                </div>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <SubmitButton>Save</SubmitButton>
                  <ConfirmButton action={deleteInterview.bind(null, id)} title="Delete this interview?" description="Its events and any flights picked for it go too." variant="ghost">
                    Delete interview
                  </ConfirmButton>
                </div>
              </ActionForm>
            </CardContent>
          </Card>
        </div>

        <aside className="min-w-0 flex-[1_1_20rem] space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Travel for this interview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!stop && <p className="text-muted-foreground">{events.some((e) => e.inPerson) ? "Set a location so the planner can route you here." : "All events are virtual: no travel."}</p>}
              {stop && (
                <>
                  <p>
                    <span className="block text-muted-foreground">Land by</span>
                    {fmtDay(stop.mustArriveBy)} {fmtTime(stop.mustArriveBy)}
                  </p>
                  <p>
                    <span className="block text-muted-foreground">Free to leave</span>
                    {fmtDay(stop.freeFrom)} {fmtTime(stop.freeFrom)}
                  </p>
                  <p>
                    <span className="block text-muted-foreground">Getting there</span>
                    {inPick
                      ? `${inPick.offer.from} → ${inPick.offer.to}, landing ${fmtDay(inPick.offer.arriveLocal)} ${fmtTime(inPick.offer.arriveLocal)}`
                      : stop.drivable
                        ? "Drive from home"
                        : stop.airport
                          ? `Fly into ${stop.airport}`
                          : "No airport found nearby"}
                  </p>
                  {!trip && stop.drivable && (
                    <div className="flex flex-wrap items-center gap-2">
                      <HotelNightButton interviewId={id} on={!!stop.hotelNightBefore} />
                      {localStay && (
                        <Link href={`/trips/stay?key=${encodeURIComponent(localStay.key)}`} className="font-medium text-chart-1 hover:underline">
                          {s.hotelPicks.get(localStay.key) ? `${s.hotelPicks.get(localStay.key)!.hotel.name} →` : "Pick a hotel →"}
                        </Link>
                      )}
                    </div>
                  )}
                  {trip && (
                    <Link href={`/trips/${trip.stops[0].interviewId}`} className="inline-block font-medium text-chart-1 hover:underline">
                      Open the trip →
                    </Link>
                  )}
                </>
              )}
            </CardContent>
          </Card>
          {lat != null && lng != null && (
            <SeasonMap points={[{ id, kind: "interview", label: shortName(program), lat, lng }, ...airports.slice(0, 3).map((a) => ({ id: a.iata, kind: "program" as const, label: a.iata, sub: a.name, lat: a.lat, lng: a.lng }))]} height={260} />
          )}
        </aside>
      </div>
    </div>
  );
}
