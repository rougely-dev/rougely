# Tomorrow's plan

Notes written at the user's request so the plan survives a new session.
Status: item 1 is **done**. Items 2 and 3 are still to start.

## 0. Persistent rank history, so "hot" is real — DONE

The momentum on a card used to fall back to a peer comparison whenever there
was no stored snapshot, because the history lived in a file on the instance's
disk and Render wipes that on every deploy. The history now lives in Postgres.

- `server/db/schema.ts` holds the `rank_snapshots` table (asin, rank, units,
  at) with an index on (asin, at).
- `server/db/client.ts` creates the connection lazily, so the pool is only
  opened when `DATABASE_URL` is set.
- `server/lib/rankHistory.ts` is now async and reads and writes through
  Drizzle. Without a database it still falls back to `.data/rank-history.json`.
- `server/lib/pipeline.ts` awaits the history, and `server/lib/board.ts`
  prunes snapshots older than 30 days after each rebuild.
- A snapshot only counts as a comparison point once it is at least two hours
  old, so two refreshes minutes apart never look like a trend.
- `GET /api/history` reports how much history is stored and where.

**Deploy note:** `DATABASE_URL` has to be added to the Render service
environment. It is not committed to the repository.

### Where this stands right now

- The code is committed (`9eb5460`, "Store the rank history in Postgres so
  momentum survives deploys") and pushed to `main`.
- The deploy **did** work: `GET /api/history` answers on the live site.
- But it reports `"storage":"file"`, because `DATABASE_URL` is still missing
  from the Render environment. The file fallback works, but Render wipes the
  disk on every deploy, so the history does not survive.
- **Next action for the user:** Render → rougely → Environment → add
  `DATABASE_URL` (the Neon connection string, copied from the Neon console) →
  save → Manual Deploy. Then check `https://rougely.onrender.com/api/history`
  and confirm it says `"storage":"postgres"`.
- After that: confirm the momentum labels on the board cards read real
  "Rising"/"Falling" once a snapshot is at least two hours old, and confirm
  the history still exists after the next deploy.

## 1. Landing page shows today's top 30 hot items by ROI — DONE

The landing page is now a **daily board**: one canonical list of the 30
best-ROI opportunities, built on the server from several seed keywords so it
is not limited to a single niche.

- `server/lib/board.ts` builds the board from
  `BOARD_KEYWORDS` (led strip lights, pet slow feeder bowl, self cleaning
  mop, under sink mat, dash cam 4k), 12 listings each, deduplicated by ASIN.
- It publishes **incrementally**: each keyword is scraped in turn and the
  board is republished, so visitors never wait for the whole thing.
- The board is cached in memory and on disk (`.data/board.json`), with a
  30 minute freshness window and a background rebuild.
- `GET /api/board` serves it. `GET /api/opportunities` keeps serving
  per-keyword searches and its limit cap was raised from 20 to 30.
- The client (`app/(tabs)/index.tsx`) loads the board on arrival, shows it
  under the name **Roguely Picks**, and keeps per-keyword searching. There is
  a "Back to Roguely Picks" button to return to the board.

Verified locally: 62 listings on the board, top 30 cut by ROI, ROI strictly
descending (237% down to 28%), 2 products with no genuine quote and no ROI
shown, no console errors, desktop and mobile.

## 2. Make the site more appealing — MOSTLY DONE

A visual and polish pass on the whole app.

Done:

- **New hero** (`components/Hero.tsx`): gradient panel in the logo palette,
  brand row, "Roguely Picks" title, search field, suggestion chips and a live
  stats strip (hot items, how many have a real quote, best ROI, units/month).
  The stats are computed from the live list, so the hero never claims more
  than the cards can back up.
- **Responsive hero**: smaller logo, title and stat tiles on a phone, so the
  first screen stays tidy at 390px.
- **Opportunity cards**: bigger title and image, wider metrics column, the
  supplier quote promoted to its own labelled line.
- **ROI badge**: theme-aware now, so the gold/silver/bronze tones read
  correctly in light mode instead of staying dark.
- **Board wording**: the landing board is called **Roguely Picks**, with a
  "Back to Roguely Picks" button after a search.
- **Board warnings**: the amber banner now says "Some of the tracked niches
  could not be refreshed on this pass" rather than talking about "live
  fields", which was wrong for a board.
- **Board rebuild**: a rebuild now starts from an empty list, so listings
  that drop out of the live results no longer pile up across refreshes.

Still worth doing:

- Typography scale and rhythm across the remaining screens.
- Light mode polish on Saved, Compare and Assumptions.
- Empty, loading and error states beyond the Discover screen.
- The onboarding modal could use the same polish as the hero.

## 3. Launch as an iPhone app

Discuss and plan the App Store path. Nothing to build yet.

Current state that matters:

- The project is an Expo app, so iOS is already possible in principle.
- `app.json` currently sets `"orientation": "portrait"`, an Expo icon and
  an Expo splash screen, all derived from the logo.
- The app is currently built for the web, with `web.output: "static"` and a
  single Node process in `server/standalone.ts` that serves both the web app
  and the live data API.
- The live data pipeline lives in `server/` and uses Node's `fetch`, so it
  can run on a native server, but the iOS app itself cannot scrape Amazon
  from the device. It will need to point at a hosted API.
- That means the free Render deployment has to keep running for the iOS app
  to work, and it sleeps when idle.

Things to work out together:

- Expo's EAS build process and whether it needs a paid Apple Developer
  account (it does: $99/year).
- Which screens make sense on a phone, and whether Saved and Compare need
  to work offline.
- Whether the hosted API needs auth or a rate limit once it is public.
- App Store review: the app scrapes Amazon and Made-in-China, so the data
  source needs to be disclosed clearly.
- TestFlight for internal testing before the public release.

## Working agreements for this project

- Product name is **Rougely**. No "scout" branding anywhere.
- **Live real data only.** Never fabricate a number. If there is no genuine
  supplier quote, show no ROI rather than an invented one.
- ROI must be a true landed-cost figure: wholesale price plus shipping,
  FBA fee, duty and prep.
- The top ROI listings must be in descending ROI order.
- Clean, modern SaaS look. Dark mode, responsive, non-technical friendly.
- Keep the data layer simple and replaceable with real APIs or scrapers.

## How to deploy a change

```bash
npm ci --legacy-peer-deps
npm run build     # exports the web app and bundles the server
npm run start     # listens on PORT (default 8080)
```

- Push with `scripts/push-to-github.sh`. It uses the SSH deploy key, so no
  token is needed.
- Render auto-deploy has been unreliable. After pushing, check
  **Settings → Build & Deploy → Auto-Deploy** on Render, or trigger
  **Manual Deploy → Deploy latest commit**.
- The live site is https://rougely.onrender.com.
- `.github/workflows/keep-awake.yml` pings the health endpoint every 10
  minutes so the free tier does not sleep.
