import Link from "next/link";
import { requireUser } from "@/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/kit";
import { ActionForm, SubmitButton } from "@/components/form-bits";
import { saveHomeBase } from "@/lib/actions";
import { getSeasonPlan, listPeople, shortName } from "@/lib/data";
import { isAdmin } from "@/lib/signup";
import { InvitePeople } from "./InvitePeople";
import { hasGoogleMaps } from "@/lib/google/maps";
import { AIRPORTS } from "@/lib/geo";
import { CARDS } from "@/lib/cards/catalog";
import { FELLOWSHIP_TYPES } from "@/lib/fellowships";
import { fmtHours } from "@/lib/format";

export default async function SettingsPage() {
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  const p = s.profile;
  const labels = new Map(s.rows.map((r) => [r.interview.id, shortName(r.program)]));
  const large = AIRPORTS.filter((a) => a.large).sort((a, b) => a.iata.localeCompare(b.iata));
  const others = AIRPORTS.filter((a) => !a.large).sort((a, b) => a.iata.localeCompare(b.iata));
  const admin = isAdmin(user.email);
  const people = admin ? await listPeople() : [];

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Home base</span>
      </nav>
      <div>
        <h1 className="text-3xl font-normal tracking-tight">Fellowship, home base and travel rules</h1>
        <p className="mt-1.5 text-muted-foreground">Where every trip starts and ends, and how the planner chooses between flying, driving and staying out.</p>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <ActionForm action={saveHomeBase} success="Saved. Trips re-planned." reset={false} className="min-w-0 flex-[999_1_32rem] space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Fellowship</CardTitle>
              <CardDescription>The program list, search and paste matching use this type.</CardDescription>
            </CardHeader>
            <CardContent>
              <Field label="Fellowship type">
                <Select name="fellowshipType" defaultValue={p.fellowshipType}>
                  {Object.entries(FELLOWSHIP_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Home base</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Where you live or work" hint={hasGoogleMaps() ? "Found on Google Maps, for drive times." : "Without a Google Maps key, the airport's location is used."}>
                  <Input name="homeAddress" defaultValue={p.homeAddress ?? ""} placeholder="e.g. UCLA, Westwood, Los Angeles, CA" />
                </Field>
              </div>
              <Field label="Home airport" required>
                <Select name="homeAirport" defaultValue={p.homeAirport ?? ""} required>
                  <option value="" disabled>
                    Choose an airport
                  </option>
                  <optgroup label="Major airports">
                    {large.map((a) => (
                      <option key={a.iata} value={a.iata}>
                        {a.iata} · {a.city}, {a.state}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Other airports">
                    {others.map((a) => (
                      <option key={a.iata} value={a.iata}>
                        {a.iata} · {a.city}, {a.state}
                      </option>
                    ))}
                  </optgroup>
                </Select>
              </Field>
              <Field label="Drive instead of flying under (hours)" hint="Interviews this close to home are drives; so are short hops between interviews.">
                <Input type="number" name="maxDriveHours" min={0} max={12} step={0.5} defaultValue={p.maxDriveHours} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Flights</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Cabin">
                <Select name="cabin" defaultValue={p.cabin}>
                  <option value="economy">Economy</option>
                  <option value="premium_economy">Premium economy</option>
                  <option value="business">Business</option>
                </Select>
              </Field>
              <Field label="Stops">
                <Select name="maxStops" defaultValue={String(p.maxStops)}>
                  <option value="0">Nonstop only</option>
                  <option value="1">Up to 1 stop</option>
                  <option value="2">Up to 2 stops</option>
                </Select>
              </Field>
              <Field label="Preferred airlines" hint="Codes, e.g. DL, UA. Ranked first, and assumed for lounge access on flights not picked yet.">
                <Input name="preferredAirlines" defaultValue={p.preferredAirlines.join(", ")} />
              </Field>
              <Field label="Airlines to avoid" hint="Codes, e.g. AA, B6. Ranked last and left out of the lounge math.">
                <Input name="avoidedAirlines" defaultValue={p.avoidedAirlines.join(", ")} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-medium">Card recommendation</CardTitle>
              <CardDescription>Your assumptions for the season&apos;s card math.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Checked bags per flight">
                <Select name="checkedBags" defaultValue={String(p.checkedBags)}>
                  <option value="0">Carry-on only</option>
                  <option value="1">1 checked bag</option>
                </Select>
              </Field>
              <Field label="A lounge visit is worth ($)">
                <Input type="number" name="loungeVisitValue" min={0} max={200} defaultValue={p.loungeVisitValue} />
              </Field>
              <Field label="Highest annual fee ($)" hint="Cards above this rank last, but we'll still say if one comes out ahead.">
                <Input type="number" name="maxAnnualFee" min={0} max={2000} step={5} defaultValue={p.maxAnnualFee} />
              </Field>
              <Field label="Guests in lounges" hint="Someone usually flying with you. Guest rules differ a lot by card.">
                <Select name="loungeGuests" defaultValue={String(p.loungeGuests)}>
                  <option value="0">Just me</option>
                  <option value="1">Me + 1</option>
                  <option value="2">Me + 2</option>
                </Select>
              </Field>
              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-sm font-medium">Cards you already have</legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CARDS.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="ownedCards" value={c.id} defaultChecked={p.ownedCards.includes(c.id)} /> {c.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <details className="sm:col-span-2">
                <summary className="cursor-pointer text-sm font-medium">Welcome offers you&apos;ve been shown</summary>
                <p className="mt-1 text-sm text-muted-foreground">
                  Issuers personalize offers (the Platinum can go well above its public one). Check yours on the issuer&apos;s site, which doesn&apos;t affect your credit, and enter the
                  points here. Blank uses the typical offer.
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {CARDS.filter((c) => c.welcomeBonus).map((c) => (
                    <Field key={c.id} label={c.name} hint={`Typical: ${c.welcomeBonus!.points.toLocaleString()}`}>
                      <Input type="number" name={`offer:${c.id}`} min={0} step={1000} defaultValue={p.welcomeOffers[c.id] ?? ""} placeholder={String(c.welcomeBonus!.points)} />
                    </Field>
                  ))}
                </div>
              </details>
            </CardContent>
          </Card>
          <SubmitButton size="lg">Save and re-plan</SubmitButton>
        </ActionForm>

        <Card className="min-w-0 flex-[1_1_20rem]">
          <CardHeader>
            <CardTitle className="font-medium">With these settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="rounded-2xl bg-status-success/60 p-3 text-status-success-foreground">
              <p className="font-medium">
                {s.plan.local.length} interview{s.plan.local.length === 1 ? " is a drive" : "s are drives"} from home
              </p>
              {s.plan.local.length > 0 && <p className="mt-1">{s.plan.local.map((l) => labels.get(l.interviewId)).join(", ")}</p>}
            </div>
            <div className="rounded-2xl bg-muted p-3">
              <p className="font-medium">{s.plan.trips.length} trips</p>
              <p className="mt-1 text-muted-foreground">Back-to-back days stay on the road; a free day in between means going home, unless you change it on the trip.</p>
            </div>
            <p className="text-muted-foreground">Drive limit: {fmtHours(p.maxDriveHours)}.</p>
          </CardContent>
        </Card>
      </div>

      {admin && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">Invite people</CardTitle>
            <CardDescription>Only people you invite can sign in. Each person sees only their own interviews.</CardDescription>
          </CardHeader>
          <CardContent>
            <InvitePeople people={people} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
