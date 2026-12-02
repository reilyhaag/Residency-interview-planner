# Operations

How Interview Planner runs on Railway. Railway settings live in the Railway dashboard; this file says what they
should be.

## Railway setup

1. New project → Deploy from GitHub repo → `reilyhaag/Residency-interview-planner`.
2. Add a **PostgreSQL** database to the project. Railway sets `DATABASE_URL` on the app service when you reference it
   (Variables → Add reference → Postgres → `DATABASE_URL`).
3. Service → Settings:
   - Build command: `npm run build` (default). Start command: `npm start` (default; migrates, then serves).
   - Healthcheck path: `/api/health`.
   - Networking → Generate domain. Put that URL in `AUTH_URL`.
4. Variables (see `.env.example` for details):

| Variable | Needed for | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | Everything | Reference from the Railway Postgres service |
| `AUTH_URL` | Sign-in links (required) | The Railway domain, e.g. `https://interview-planner.up.railway.app` |
| `AUTH_SECRET` | Sessions (required) | `openssl rand -base64 32` |
| `AUTH_RESEND_KEY` | Sign-in emails (required) | resend.com → API keys |
| `AUTH_EMAIL_FROM` | Sender address | A domain verified in Resend |
| `ADMIN_EMAILS` | Who can sign in without an invite and send invites | The admin's email |
| `ANTHROPIC_API_KEY` | Claude helper | console.anthropic.com |
| `SERPAPI_API_KEY` | Real flight results (Google Flights, search only) | serpapi.com → Your account → API key |
| `DUFFEL_ACCESS_TOKEN` | Optional alternative flight source | app.duffel.com (live account for real airlines) |
| `GOOGLE_MAPS_API_KEY` | Drive/transit times, addresses, hospital search | Google Cloud → Routes API, Geocoding API, Places API (New) |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Google map tiles | Google Cloud → Maps JavaScript API, restricted by HTTP referrer. Set **before** building |
| `SERPAPI_DAILY_CAP` | Optional: app-wide uncached SerpApi searches a day (default 300) | Your SerpApi plan |
| `GOOGLE_DAILY_CAP` | Optional: app-wide uncached Google Maps calls a day (default 3000) | Your Google budget |
| `SIGNIN_EMAIL_DAILY_CAP` | Optional: sign-in emails a day (default 90) | Under your Resend quota |
| `COPILOTKIT_TELEMETRY_DISABLED` | Optional | `true` |

Sign-up is invite-only: admins (`ADMIN_EMAILS`) invite people from the Home base page, and only admins, invited
people and existing accounts get sign-in links. Withdrawing an invite also cancels a link already emailed; Remove
deletes a member's account and plans (admins can't be removed there).

Production refuses to start without `AUTH_URL`, `AUTH_RESEND_KEY`, `AUTH_SECRET` or `DATABASE_URL` (see
`src/lib/env-check.ts`), so a missing setting fails the deploy visibly rather than half-working. An empty
`ADMIN_EMAILS` is logged as a warning.

## Deploys and migrations

`npm start` runs `node src/db/migrate.mjs && next start`. Each deploy applies new migrations in `drizzle/`, upserts
the seeded programs (only rows with `source = 'seed'`, never ones people added), moves interviews off any seeded
program that's no longer listed (the old residency list) to its fellowship entry, then starts the app. A failing
migration stops the new deployment; with the healthcheck set, Railway keeps serving the old one.

Schema changes: edit `src/db/schema.ts`, run `npm run db:generate`, read the SQL, commit both. CI fails if they
disagree. Keep migrations additive while old code is still serving.

## Limits

Paid services have daily caps counted in Postgres (`usage_counters`, `src/lib/usage.ts`): per person, 80 uncached
flight and hotel searches, 60 helper messages, and 25 pasted schedules read by Claude (after that, the rule-based
reader); app-wide, the SerpApi and Google caps above. Sign-in emails: one a minute and 3 an hour / 10 a day per
address, 30 an hour per IP, and the app-wide daily cap. Imports take up to 60 interviews at a time.

## Security headers

Pages get a per-request nonce Content-Security-Policy from `src/proxy.ts` (`src/lib/csp.ts`): only the app's own
scripts run. Google Maps needs `'unsafe-eval'`, so that's allowed only when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set.

## Costs and caching

- Flight searches are cached for 6 hours per route and date (`api_cache`), so reopening a leg doesn't use another
  search. The app never books: you book on the airline's site.
- Google Routes results are cached for 7 days per place pair and hour; geocodes for 90 days; Places searches 30 days.
- The Claude helper keeps conversations in `agent_threads` and compacts long ones; ones untouched for 30 days are
  deleted when that person starts a new one and for everyone at each deploy. Only the newest 4 photos in a
  conversation are kept. `AGENT_MODEL` picks the model.
- Each deploy also clears cache rows older than 90 days and usage counters older than a week. A failed Google
  lookup isn't cached; an address Google can't find is cached for a day.

## Healthcheck, logs, backups

- `GET /api/health` → `200 {"ok":true}` when Postgres answers, `503` when it doesn't.
- Uncaught server errors are logged as one JSON line (`src/instrumentation.ts`); filter Railway logs for `"level":"error"`.
- Turn on Railway's Postgres backups (Postgres service → Backups).

## Keeping data current

- Programs: `src/data/fellowship-programs.json` (id, slug, fellowship type, site, coordinates). Add or fix entries and
  redeploy; nicknames that match pasted names live in `ALIASES` in `src/lib/agenda.ts`.
- Card terms and welcome offers: `src/lib/cards/catalog.ts`; bump `TERMS_CHECKED` when you review them.
- Lounges: `LOUNGE_SITES` in the same file (airport, where, and which airlines reach it airside); bump
  `LOUNGES_CHECKED` when you review them.
- Airports: `src/data/airports.json` from OurAirports (US, scheduled service).
