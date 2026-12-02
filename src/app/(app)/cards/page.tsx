import Link from "next/link";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { costOf, getSeasonPlan, seasonFlights } from "@/lib/data";
import { bestForLounges, recommendCards, type CardScore } from "@/lib/cards/recommend";
import { TERMS_CHECKED } from "@/lib/cards/catalog";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const AIRLINE: Record<string, string> = { AA: "American", DL: "Delta", UA: "United", WN: "Southwest", AS: "Alaska", B6: "JetBlue", NK: "Spirit", F9: "Frontier", HA: "Hawaiian" };

function Breakdown({ s }: { s: CardScore }) {
  const cells = [
    { label: "Points on flights + hotels", value: money(s.pointsValue), note: `${s.points.toLocaleString()} pts` },
    { label: "Welcome bonus", value: s.bonusValue ? money(s.bonusValue) : "—", note: s.card.welcomeBonus ? `${s.card.welcomeBonus.points.toLocaleString()} pts` : undefined },
    { label: "Credits you'd use", value: money(s.creditsValue) },
    { label: "Lounge visits", value: `${s.loungeVisits.length} · ${money(s.loungeValue)}` },
    { label: s.bagSavings ? "Bag fees saved" : "Annual fee", value: s.bagSavings ? money(s.bagSavings) : `−${money(s.fee)}` },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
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
  const hotelSpend = costOf(s).hotels;
  const prefs = { checkedBags: s.profile.checkedBags, loungeVisitValue: s.profile.loungeVisitValue, maxAnnualFee: s.profile.maxAnnualFee, ownedCards: s.profile.ownedCards, hotelSpend };
  const scores = recommendCards(flights, prefs);
  const top = scores[0];
  const lounge = bestForLounges(scores);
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
          What each card earns on your {flights.length} flights, the lounges you&apos;d actually walk past, and the credits you&apos;d use, minus the fee. Unpicked flights count at an
          estimated fare with no airline yet.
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
                  <p className="text-xs text-muted-foreground">First year, with bonus</p>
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

      <p className="text-sm text-muted-foreground">
        Card terms were last checked {TERMS_CHECKED}; fees and benefits change, so confirm on the issuer&apos;s site before applying. Points valued at about 1–1.5¢. Not financial advice.
        Change your assumptions (lounge value, bags, fee limit, cards you have) on{" "}
        <Link href="/settings" className="underline">
          Home base
        </Link>
        .
      </p>
    </div>
  );
}
