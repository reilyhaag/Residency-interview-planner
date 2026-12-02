# Interview Planner

Plans travel for orthopaedic surgery fellowship interview season (for residents applying to fellowship). Pick your
fellowship type, paste your interview list; the app finds each program, works out trips from your home base (drives for anything close, staying on the road for back-to-back
days, going home when there's a free day), searches flights for each leg (Google Flights via SerpApi; search only, you book on the airline's site) against
the time you're actually free,
shows drive / transit / rideshare options at each airport (and a rental car when a trip has a drive in the middle),
flags overlapping interviews and picks the plan has moved away from, exports the season to your calendar (.ics), and
recommends a credit card from the flights you pick: welcome offers, credits you'd use, and the lounges you can actually
reach at each airport, by terminal and airline. Interview dates are treated as fixed: the planner never suggests moving one.
A Claude helper can look across all of it and put flights in front of you to pick.

Next.js 16, shadcn/ui, Drizzle ORM and Postgres, deployed on Railway. Same setup as doctor-tracker.

## Running it locally

Needs Node 22 or newer and a Postgres database.

```sh
cp .env.example .env      # then fill in DATABASE_URL and AUTH_SECRET at least
npm ci
npm run db:migrate        # migrations, then seeds the program list
npm run dev
```

Without `AUTH_RESEND_KEY`, sign-in links print to the server console. Every external service is optional locally:
no SerpApi key means sample fares, no Google key means estimated drive times and OpenStreetMap, no Anthropic key
means the helper says it isn't available.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on http://localhost:3000 |
| `npm run typecheck` | TypeScript check |
| `npm test` | Vitest: trip planner, agenda parser and matcher, card recommender and lounges, issues, calendar, CSP; with `DATABASE_URL`, authorization tests on a throwaway database |
| `npm run db:generate` | Generate a migration in `drizzle/` from `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations and seed programs from `src/data/fellowship-programs.json` |
| `npm run build` / `npm start` | Production build; `start` migrates first, then serves |

## How it's put together

- `src/lib/itinerary.ts`: the planner. Interviews (each with events: interview day, dinner, tour, second look) become
  trips and legs with "leave after" / "arrive by" windows. Pure and tested.
- `src/lib/agenda.ts`: parses pasted lists ("Thu, Jan 7, 2027 &lt;tab&gt; HSS") and matches names to programs.
- `src/lib/flights/`: Google Flights via SerpApi (or Duffel), cached 6 hours; sample fares without a key; plus
  Google Flights / Kayak links.
- `src/lib/google/maps.ts`: Routes API (drive and transit), Geocoding, Places (hospitals). Cached in `api_cache`.
- `src/lib/cards/`: card catalog (terms dated in `TERMS_CHECKED`; welcome offers; lounges by airport, terminal and the
  airlines that reach them, dated in `LOUNGES_CHECKED`) and the season recommender.
- `src/lib/issues.ts`: what needs a look (overlaps, red-eyes, too-tight legs, costly gaps, stale picks). Never
  suggests moving an interview date.
- `src/lib/calendar.ts` and `/api/calendar`: the season as an .ics file.
- `src/lib/agent/`: the Claude helper, ported from doctor-tracker (CopilotKit + Messages API loop, stored
  transcripts, compaction), with travel tools.
- `src/data/`: airports (OurAirports, public domain) and the curated fellowship list: all nine types in
  `src/lib/fellowships.ts` (sports medicine, hand, spine, adult reconstruction, trauma, pediatrics, foot & ankle,
  shoulder & elbow, oncology), broad but not complete. There's no public fellowship directory API, so programs are maintained by hand;
  anything missing is found on Google Places.

## Deploying

See [docs/operations.md](docs/operations.md): Railway setup, the variables each service needs, healthcheck and
backups.
