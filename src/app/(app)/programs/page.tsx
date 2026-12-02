import Link from "next/link";
import { requireUser } from "@/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { SeasonMap } from "@/components/map/SeasonMap";
import { getProfile, searchPrograms } from "@/lib/data";
import { FELLOWSHIP_TYPES, type FellowshipType } from "@/lib/fellowships";
import { hasGoogleMaps, searchHospitals } from "@/lib/google/maps";
import { AddFromPlace, AddFromProgram } from "./AddButtons";

export default async function ProgramsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const user = await requireUser();
  const { fellowshipType } = await getProfile(user.id);
  const typeLabel = FELLOWSHIP_TYPES[fellowshipType as FellowshipType] ?? "Orthopaedic";
  const [list, places] = await Promise.all([searchPrograms(user.id, q, q ? 40 : 200), q.trim().length >= 3 ? searchHospitals(q).catch(() => []) : Promise.resolve([])]);
  const points = list.filter((p) => p.lat != null && p.lng != null).map((p) => ({ id: p.id, kind: "program" as const, label: p.name, sub: `${p.city}, ${p.state}`, lat: p.lat!, lng: p.lng! }));

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Programs</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-normal tracking-tight">{typeLabel} fellowships</h1>
        <Link href="/settings" className="text-sm underline">
          Change fellowship type
        </Link>
      </div>
      {!list.length && !q && (
        <p className="rounded-2xl bg-muted p-4 text-sm">
          We don&apos;t have a list of {typeLabel.toLowerCase()} fellowships yet. Search any hospital below to add interviews; pasted schedules are looked up on Google Maps too.
        </p>
      )}
      <form role="search" className="flex max-w-xl gap-2">
        <label htmlFor="q" className="sr-only">
          Search programs
        </label>
        <Input id="q" name="q" defaultValue={q} placeholder="Program, hospital, city or state" />
        <Button type="submit" size="lg">
          Search
        </Button>
      </form>

      <SeasonMap points={points} height={340} />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th className="px-5 py-2.5 font-medium">Program</th>
                <th className="px-2 py-2.5 font-medium">Hospital</th>
                <th className="px-2 py-2.5 font-medium">City</th>
                <th className="px-5 py-2.5 font-medium">
                  <span className="sr-only">Add</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="border-t hover:bg-muted/50">
                  <td className="px-5 py-2.5 font-medium">{p.name}</td>
                  <td className="px-2 py-2.5 text-muted-foreground">{p.hospital}</td>
                  <td className="px-2 py-2.5 whitespace-nowrap">
                    {p.lat == null || !p.state ? <span className="text-muted-foreground">Location not set</span> : `${p.city}, ${p.state}`}
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <AddFromProgram programId={p.id} />
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-muted-foreground">
                    No programs match &ldquo;{q}&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {q.trim().length >= 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">Hospitals on Google Maps</CardTitle>
            <CardDescription>
              {hasGoogleMaps() ? "Not on the list? Add an interview at any hospital." : "Add a Google Maps key to search every hospital."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {places.map((h) => (
              <div key={h.placeId} className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{h.name}</p>
                  <p className="text-sm text-muted-foreground">{h.address}</p>
                </div>
                <AddFromPlace place={h} />
              </div>
            ))}
            {hasGoogleMaps() && !places.length && <p className="text-sm text-muted-foreground">No hospitals found.</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
