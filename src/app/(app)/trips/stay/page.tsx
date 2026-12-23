import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Star } from "lucide-react";
import { requireUser } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SeasonMap } from "@/components/map/SeasonMap";
import { MapLegend } from "@/components/map/MapLegend";
import { seasonPlan, interviewDay, shortName } from "@/lib/data";
import { rankHotels, searchHotels } from "@/lib/hotels";
import { UsageLimitError } from "@/lib/usage";
import type { HotelSearchResult } from "@/lib/hotel-types";
import { fmtDay, fmtTime, money } from "@/lib/format";
import { HotelPickControls, NoHotelButton, PickHotelButton } from "./HotelButtons";
import { BookingProblem } from "@/components/BookingProblem";
import { PaidPrice } from "@/components/PaidPrice";

export default async function StayPage({ searchParams }: { searchParams: Promise<{ key?: string; name?: string }> }) {
  const { key, name: hotelName } = await searchParams;
  const user = await requireUser();
  const s = await seasonPlan(user.id);
  const stay = s.stays.find((x) => x.key === key);
  if (!stay) notFound();
  const row = s.rows.find((r) => r.interview.id === stay.interviewId)!;
  const name = shortName(row.program);
  const place = row.interview.address || [row.program.hospital ?? row.program.name, row.program.city, row.program.state].filter(Boolean).join(", ");
  const day = interviewDay(row.events);

  let result: HotelSearchResult | null = null;
  let limited = false;
  try {
    result = await searchHotels({ near: stay.location, place, checkIn: stay.checkIn, checkOut: stay.checkOut, name: hotelName, city: [row.program.city, row.program.state].filter(Boolean).join(", ") }, user.id);
  } catch (e) {
    if (e instanceof UsageLimitError) limited = true;
    else console.error("[hotels] search failed", e);
  }
  // A name search: in the order Google matched them; otherwise closest good value first.
  const hotels = result ? (hotelName ? result.hotels.slice(0, 15) : rankHotels(result.hotels).slice(0, 15)) : [];
  const pick = s.hotelPicks.get(stay.key);
  const stayRef = { key: stay.key, checkIn: stay.checkIn, checkOut: stay.checkOut };
  const ownStay = pick?.hotel.provider === "own";
  const points = [
    ...(stay.location ? [{ id: "interview", kind: "interview" as const, focus: true, label: name, sub: "Interview site", lat: stay.location.lat, lng: stay.location.lng }] : []),
    ...hotels.filter((h) => h.lat != null && h.lng != null).map((h) => ({ id: h.id, kind: "hotel" as const, picked: pick?.hotel.id === h.id, label: h.name, sub: h.nightly ? `${money(h.nightly)}/night` : undefined, lat: h.lat!, lng: h.lng! })),
  ];

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/">Home</Link> <span aria-hidden>/</span> <Link href="/trips">Trips</Link> <span aria-hidden>/</span> {stay.tripIndex >= 0 ? <Link href={`/trips/${s.plan.trips[stay.tripIndex].stops[0].interviewId}`}>Trip {stay.tripIndex + 1}</Link> : <Link href="/trips#drives">Drives from home</Link>} <span aria-hidden>/</span>{" "}
        <span className="text-foreground">Hotel</span>
      </nav>
      <div>
        <p className="text-sm text-muted-foreground">
          {fmtDay(stay.checkIn)} – {fmtDay(stay.checkOut)} · {stay.nights} night{stay.nights > 1 ? "s" : ""}
        </p>
        <h1 className="mt-1 text-3xl font-normal tracking-tight">Hotels near {name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Near {place}
          {day?.startTime && ` · interview starts ${fmtTime(day.startTime)}`}
        </p>
        <div className="mt-3">
          <NoHotelButton stay={stayRef} current={ownStay} />
        </div>
      </div>

      {pick && ownStay && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">No hotel needed</CardTitle>
            <CardDescription>{pick.hotel.name}. This stay counts as $0. Pick a hotel below if that changes.</CardDescription>
            <CardAction>
              <HotelPickControls stayKey={stay.key} booked={false} removeOnly />
            </CardAction>
          </CardHeader>
        </Card>
      )}

      {pick && !ownStay && (
        <Card>
          <CardHeader>
            <CardTitle className="font-medium">Your pick</CardTitle>
            <CardAction>
              <Badge variant={pick.status === "booked" ? "success" : "info"}>{pick.status === "booked" ? "Booked" : "Tentative"}</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            <div className="flex-1">
              <p className="text-lg">{pick.hotel.name}</p>
              <p className="text-sm text-muted-foreground">
                {pick.paidPrice != null ? `${money(pick.paidPrice)} paid · ` : pick.hotel.nightly != null ? `${money(pick.hotel.nightly)}/night · ` : ""}
                {pick.hotel.miles != null && `${pick.hotel.miles} mi from the interview`}
              </p>
            </div>
            <HotelPickControls stayKey={stay.key} booked={pick.status === "booked"} />
            <BookingProblem kind="hotel" pickKey={stay.key} problem={pick.problem} />
            <div className="basis-full">
              <PaidPrice kind="hotel" pickKey={stay.key} paid={pick.paidPrice} quoted={pick.hotel.total ?? (pick.hotel.nightly != null ? pick.hotel.nightly * stay.nights : null)} />
            </div>
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        <SeasonMap points={points} height={320} />
        <MapLegend items={[["focus", `${name} (interview)`], ...(pick ? ([["picked", "Your hotel"]] as const) : []), ["hotel", "Other hotels"]]} />
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="py-4">
          <CardTitle className="font-medium">
            {hotels.length} hotel{hotels.length === 1 ? "" : "s"}
            {hotelName ? ` matching “${hotelName}”` : ""}
          </CardTitle>
          <CardDescription>{hotelName ? "Matches by name, any distance." : "Closest good-value options first."} Book on the hotel&apos;s site to earn points.</CardDescription>
          <form action="/trips/stay" className="mt-2 flex max-w-md gap-2">
            <input type="hidden" name="key" value={stay.key} />
            <Input name="name" defaultValue={hotelName ?? ""} placeholder="Search by name, e.g. Hotel Nikko" aria-label="Hotel name" />
            <Button type="submit" size="sm" variant="outline" className="rounded-full">
              Search
            </Button>
            {hotelName && (
              <Link href={`/trips/stay?key=${encodeURIComponent(stay.key)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Clear
              </Link>
            )}
          </form>
          {result && (
            <CardAction>
              <a href={result.searchUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline">
                Google Hotels <ExternalLink className="size-3" aria-hidden />
              </a>
            </CardAction>
          )}
        </CardHeader>
        {result?.sample && <p className="border-t bg-status-warning px-6 py-2 text-sm text-status-warning-foreground">Sample hotels for trying the app. Add a SerpApi key for real Google Hotels results.</p>}
        {!result && (
          <p className="border-t px-6 py-4 text-sm text-muted-foreground">
            {limited ? "You've reached today's limit of new hotel searches. Searches you've already run still work." : "The hotel search didn't answer. Try again in a minute, or use Google Hotels."}
          </p>
        )}
        <ul>
          {hotels.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-4 border-t px-6 py-3.5">
              {h.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={h.image} alt="" className="size-14 rounded-xl object-cover" />
              ) : (
                <span className="size-14 rounded-xl bg-muted" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {h.link && /^https:\/\//.test(h.link) ? (
                    <a href={h.link} target="_blank" rel="noreferrer" className="hover:underline">
                      {h.name}
                    </a>
                  ) : (
                    h.name
                  )}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  {h.miles != null && <span>{h.miles} mi away</span>}
                  {h.stars != null && <span>{h.stars}-star</span>}
                  {h.rating != null && (
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="size-3.5" aria-hidden /> {h.rating.toFixed(1)}
                      {h.reviews != null && ` (${h.reviews.toLocaleString()})`}
                    </span>
                  )}
                  {h.amenities.slice(0, 3).map((a) => (
                    <span key={a}>· {a}</span>
                  ))}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-light tabular-nums">{h.nightly != null ? money(h.nightly) : "—"}</p>
                <p className="text-xs text-muted-foreground">{h.total != null ? `${money(h.total)} total` : "per night"}</p>
              </div>
              <PickHotelButton stay={stayRef} hotel={h} current={pick?.hotel.id === h.id} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
