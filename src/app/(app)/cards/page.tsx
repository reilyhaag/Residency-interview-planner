import Link from "next/link";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cardPrefs, getSeasonPlan, seasonFlights } from "@/lib/data";
import { bestAboveLimit, bestForLounges, loungeMap, recommendCards, type CardScore } from "@/lib/cards/recommend";
import { AIRLINE_NAME, cardById, LOUNGES_CHECKED, TERMS_CHECKED, TERMS_SOURCE } from "@/lib/cards/catalog";
import { fmtShort, money } from "@/lib/format";
import { cn } from "@/lib/utils";

const AIRLINE = AIRLINE_NAME;
/** Cards compared in the lounge table: the big three lounge cards, plus the top pick and any they own. */
const LOUNGE_CARDS = ["amex_platinum", "chase_sapphire_reserve", "venture_x"];

function Breakdown({ s }: { s: CardScore }) {
  const cells = [
    { label: "Welcome offer", value: money(s.welcomeValue), note: s.card.welcomeBonus && !s.owned ? `${s.card.welcomeBonus.points.toLocaleString()} pts` : s.owned ? "You have it" : undefined },
    { label: "Points on flights", value: money(s.pointsValue), note: `${s.points.toLocaleString()} pts` },
    { label: "Credits you'd use", value: money(s.creditsValue) },
    { label: "Lounge visits", value: `${s.loungeVisits.length} · ${money(s.loungeValue + s.guestValue)}`, note: s.guestValue ? `incl. ${money(s.guestValue)} for guests` : undefined },
    ...(s.bagSavings ? [{ label: "Bag fees saved", value: money(s.bagSavings) }] : []),
    { label: "Fee this year", value: `−${money(s.fee)}` },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {cells.map((c) => (
        <div key={c.label} className="rounded-2xl bg-muted p-3">
          <p className="text-xs text-muted-foreground">{c.label}</p>
          <p className="mt-0.5 text-lg font-light">{c.value}</p>
          {c.note && <p className="text-xs text-muted-foreground">{c.note}</p>}
        </div>
      ))}
    </div>
  );
}

export default async function CardsPage() {
  const user = await requireUser();
  const s = await getSeasonPlan(user.id);
  const flights = seasonFlights(s);
  const prefs = cardPrefs(s);
  const scores = recommendCards(flights, prefs);
  const top = scores[0];
  const lounge = bestForLounges(scores);
  const above = bestAboveLimit(scores);
  const airports = loungeMap(flights);
  const compare = [...new Set([...LOUNGE_CARDS, top?.card.id, ...s.profile.ownedCards].filter((id): id is string => !!id))]
    .map((id) => cardById(id)!)
    .filter((c) => c && c.lounges.length);
  const airfare = flights.reduce((n, f) => n + f.price, 0);
  const picked = flights.filter((f) => f.picked);
  const byAirline = new Map<string, number>();
  for (const f of picked) if (f.airline) byAirline.set(f.airline, (byAirline.get(f.airline) ?? 0) + 1);
  const departures = new Map<string, number>();
  for (const f of flights) for (const a of f.departures) departures.set(a, (departures.get(a) ?? 0) + 1);
  const topAirports = [...departures].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const unpickedSpend = flights.filter((f) => !f.picked).reduce((n, f) => n + f.price, 0);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <span className="text-foreground">Cards</span>
      </nav>
      <div>
        <h1 className="text-3xl font-normal tracking-tight">Which card for interview season?</h1>
        <p className="mt-1.5 max-w-3xl text-muted-foreground">
          What each card is worth on your {flights.length} flights: the welcome offer, points, credits you&apos;d use and the lounges you can actually reach from your terminal,
          minus the fee. Unpicked flights count at an estimated fare, on whichever of {prefs.airlineOptions?.map((a) => AIRLINE[a] ?? a).join(", ")} reaches a lounge.
        </p>
      </div>

      <section className="hero-wash grid gap-5 rounded-3xl border p-6 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-3xl font-light">{money(airfare)}</p>
          <p className="text-sm text-muted-foreground">Airfare this season</p>
        </div>
        <div>
          <p className="text-3xl font-light">
            {picked.length} / {flights.length}
          </p>
          <p className="text-sm text-muted-foreground">Flights picked</p>
        </div>
        <div>
          <p className="text-base">{[...byAirline].map(([a, n]) => `${AIRLINE[a] ?? a} ${n}`).join(" · ") || "No airlines yet"}</p>
          <p className="text-sm text-muted-foreground">Airlines picked</p>
        </div>
        <div>
          <p className="text-base">{topAirports.map(([a, n]) => `${a} ×${n}`).join(" · ") || "—"}</p>
          <p className="text-sm text-muted-foreground">Where you&apos;ll wait most</p>
        </div>
      </section>

      {!flights.length && (
        <Card>
          <CardContent>
            Add interviews and a home base first: the recommendation comes from your flights. <Link href="/interviews" className="underline">Add interviews</Link>
          </CardContent>
        </Card>
      )}

      {flights.length > 0 && above && (
        <p className="rounded-2xl border p-4 text-sm">
          <span className="font-medium">{above.card.name}</span> ({money(above.card.annualFee)} a year) is above your {money(s.profile.maxAnnualFee)} fee limit, but would net{" "}
          <span className="font-medium">
            {above.net >= 0 ? "+" : "−"}
            {money(Math.abs(above.net))}
          </span>{" "}
          this season, more than the top pick below.{" "}
          <Link href="/settings" className="underline">
            Change the limit
          </Link>{" "}
          if it&apos;s worth it to you.
        </p>
      )}

      {flights.length > 0 && (
        <div className="space-y-4">
          {scores.slice(0, 6).map((sc) => (
            <Card key={sc.card.id} className={cn(sc === top && "ring-2 ring-chart-1")}>
              <CardHeader>
                <CardTitle className="text-lg font-medium">
                  {sc === top && <span className="mb-1 block text-xs font-semibold tracking-wider text-chart-1 uppercase">Best value for your season</span>}
                  {sc === lounge && sc !== top && <span className="mb-1 block text-xs font-semibold tracking-wider text-chart-1 uppercase">Most lounge access</span>}
                  {sc.card.name}
                </CardTitle>
                <CardDescription>
                  {sc.card.annualFee ? `${money(sc.card.annualFee)} a year` : "No annual fee"} · {sc.card.perks.slice(0, 2).join(" · ")}
                </CardDescription>
                <CardAction className="text-right">
                  <p className="text-xs text-muted-foreground">First year</p>
                  <p className={cn("text-2xl font-light", sc.net >= 0 ? "text-chart-1" : "text-muted-foreground")}>
                    {sc.net >= 0 ? "+" : "−"}
                    {money(Math.abs(sc.net))}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Later years {sc.ongoingNet >= 0 ? "+" : "−"}
                    {money(Math.abs(sc.ongoingNet))}
                  </p>
                  {sc.owned && <Badge variant="quiet">You have it</Badge>}
                  {sc.overBudget && <Badge variant="quiet">Over your fee limit</Badge>}
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-3">
                <Breakdown s={sc} />
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                  {sc.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                {sc === top && unpickedSpend > 0 && (
                  <p className="rounded-2xl bg-status-success/60 p-3 text-sm text-status-success-foreground">
                    Timing: your unpicked flights (~{money(unpickedSpend)}) could count toward this card&apos;s welcome-bonus spending if you open it before booking them.
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {airports.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="py-4">
            <CardTitle className="font-medium">Lounges where you&apos;ll wait</CardTitle>
            <CardDescription>
              Every airport you fly out of or connect through, and the lounges each card opens there. Many airports keep terminals apart after security, so the airline matters.
            </CardDescription>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-t text-left text-muted-foreground">
                  <th className="px-6 py-2 font-medium">Airport</th>
                  {compare.map((c) => (
                    <th key={c.id} className="px-3 py-2 font-medium">
                      {c.name}
                      {s.profile.ownedCards.includes(c.id) && <span className="font-normal"> (yours)</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {airports.map((a) => (
                  <tr key={a.airport} className="border-t align-top">
                    <td className="px-6 py-2.5">
                      <p className="font-medium">{a.airport}</p>
                      <p className="text-xs text-muted-foreground">
                        ×{a.visits} · {[...new Set(a.dates)].slice(0, 4).map(fmtShort).join(", ")}
                        {new Set(a.dates).size > 4 ? "…" : ""}
                      </p>
                    </td>
                    {compare.map((c) => {
                      const here = a.sites.filter((x) => c.lounges.includes(x.network));
                      return (
                        <td key={c.id} className="px-3 py-2.5">
                          {here.length ? (
                            here.map((x) => (
                              <p key={`${x.network}-${x.where ?? ""}`}>
                                {x.label}
                                <span className="block text-xs text-muted-foreground">
                                  {x.where ? `${x.where} · ` : ""}
                                  {x.reach}
                                </span>
                              </p>
                            ))
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t px-6 py-3 text-xs text-muted-foreground">
            Lounge locations and access rules last reviewed {LOUNGES_CHECKED}. Lounges open, move and close; Priority Pass covers more than listed. Delta Sky Club access on the Platinum is
            capped at 10 visits a year, on Delta flights only.
          </p>
        </Card>
      )}

      <p className="text-sm text-muted-foreground">
        Card terms were last checked {TERMS_CHECKED} against {TERMS_SOURCE}; welcome offers are typical public offers and yours may differ; fees and benefits change, so confirm on the issuer&apos;s site before applying. Points valued at about 1–1.5¢. Not financial advice.
        Change your assumptions (lounge value, guests, airlines, bags, fee limit, cards you have) on{" "}
        <Link href="/settings" className="underline">
          Home base
        </Link>
        .
      </p>
    </div>
  );
}
