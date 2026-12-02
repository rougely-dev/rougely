# Tomorrow's plan

Notes written at the user's request so the plan survives a new session.
Status as of the last commit: everything below is **planned, not started**.

## 1. Landing page shows today's top 30 hot items by ROI

Turn the landing page into a "today's best opportunities" view.

- Show **30** opportunities rather than the current 12.
- Ranked by **highest ROI** (the default sort already does this).
- "Hot" means the current momentum signals, so lean on the existing
  `momentum`, `salesGrowth` and `rankChange` fields rather than inventing a
  new metric.
- The list should be a snapshot of **today** — a single canonical list that
  every visitor to the landing page sees, rather than each visitor running
  their own scrape. The server already warms `led strip lights` on boot, so
  the landing list should reuse that cached snapshot.
- Decide whether the 30-item list is one keyword or a mix across categories.
  Worth asking: does the landing page stay on `led strip lights`, or should
  it aggregate the best products across several seeded keywords?

Implementation notes:

- `server/lib/live.ts` holds the caching layer and already supports
  stale-while-revalidate, so a cached 30-item snapshot can be served
  instantly while a background refresh runs.
- `server/standalone.ts` exposes `/api/opportunities` with a `limit`
  parameter that is currently capped at 20 — raise the cap to at least 30.
- `app/(tabs)/index.tsx` renders the ranked list and would need the larger
  limit plus the right empty and loading states.
- Watch the scrape time budget: 30 products means more Amazon detail
  fetches. The detail-phase circuit breaker in `server/lib/pipeline.ts`
  already exists, so a partial detail pass should degrade gracefully
  instead of failing the whole list.

## 2. Make the site more appealing

A visual and polish pass on the whole app. Nothing is broken here, so this
is about taste and feel.

- Landing page hero: make the first screen stronger.
- Opportunity cards: hierarchy, spacing, how the ROI badge reads.
- Typography scale and rhythm across screens.
- Light mode polish — it currently receives less attention than dark mode.
- Empty, loading and error states.
- Mobile pass on the landing page specifically.
- The logo is fixed and rendering in the header, the tab bar and the
  onboarding modal.

The theme is already matched to the logo
(`constants/theme.ts`), so any new colour should come from that palette.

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
