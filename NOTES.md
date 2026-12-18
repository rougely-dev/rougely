# Tomorrow's plan

Notes written at the user's request so the plan survives a new session.
Status: items 0 and 1 are **done**, item 2 is mostly done, item 3 has not
started. Production Postgres is still the one outstanding blocker.

## The empty-page bug — root cause found and fixed

The site kept showing an empty page even though the server was healthy. The
data was never missing: **Amazon was refusing the requests**.

The request headers were the cause. The server sent a **Windows Chrome**
user-agent together with `accept-language: en-US,en;q=0.9`. Amazon answers
that exact combination with either

- a 3.7 KB "Continue shopping" captcha page (HTTP 200), or
- an empty HTTP 503 that redirects to `/error/500`,

and it did so on **every** request, from every URL shape, with or without a
session cookie. The same request with a **Safari** user-agent returned the
real product page every single time.

Measured directly, same address, same moment:

| user-agent | result |
| --- | --- |
| Windows Chrome | captcha page / HTTP 503 |
| Linux Chrome | captcha page / HTTP 503 |
| Safari (macOS) | real page, 2.3 MB, 4 out of 4 |
| iPhone Safari | real page, 1.9 MB |
| Firefox | real page, 2.5 MB |

So `server/lib/http.ts` now uses the Safari string. Every one of the five
board niches, a keyword search, an ASIN search and a URL search now return
live prices, ranks, review counts and genuine supplier quotes.

Two supporting changes:

- `server/lib/session.ts` now recognises the captcha page as a failed
  attempt instead of handing it back as a successful page. Before, a captcha
  was counted as a good response, which reset the rate-limit cooldown and
  told the server it was safely inside Amazon's allowance.
- Amazon detail pages are now fetched **one at a time** (`amazonConcurrency`
  in `server/lib/pipeline.ts`). Three at once was a burst, and bursts are
  what triggers the block. Supplier lookups still run three at a time,
  because Made-in-China is a different host and is not blocked by Amazon.

## Durability without a database — the published snapshot

The board and the rank history used to need `DATABASE_URL` on Render, because
the host wipes the instance disk on every deploy. Setting that variable needs
the Render dashboard, and there is no Render API key or logged-in session
available in this sandbox, so the step could not be done from here.

The dependency has been removed instead.

- `server/lib/snapshot.ts` reads a published snapshot of the board and the
  rank history from a public branch of the repository:
  `rougely-dev/rougely` → branch `data-snapshots` → `data/board.json.gz` and
  `data/history.json.gz`. The files are gzipped because they are committed
  over and over.
- `server/standalone.ts` reads the snapshot on a cold start and restores both
  the board (`restorePublishedBoard`) and the history
  (`restorePublishedHistory`) before the background rebuild starts. The site
  is therefore never empty after a deploy.
- `GET /api/snapshot` returns the live board and the live history. The
  GitHub Action reads it and commits the result.
- `.github/workflows/keep-awake.yml` runs every 10 minutes **and on every push
  to `main`**. It pings the health endpoint so the free-tier instance stays
  warm, and it publishes the snapshot in the same run: it reads
  `https://rougely.onrender.com/api/snapshot` and force-pushes the two
  gzipped files to the `data-snapshots` branch. It uses the workflow's own
  `GITHUB_TOKEN`, so no secret is involved and no dashboard access is needed.
  The push trigger matters because the GitHub scheduler on a free account can
  skip runs for hours; a push always fires.
- `.github/workflows/publish-snapshot.yml` remains as a second, independent
  publisher on its own schedule, so one broken workflow cannot leave the
  snapshot stale.
- `scripts/publish-snapshot.sh` does the same thing from a laptop, for the
  moments when a deploy happens and the snapshot has to be refreshed by hand.
- `SNAPSHOT_BASE_URL` points the reader somewhere else, which is what makes
  the whole path testable without the network.

The repository is public and the snapshot holds nothing but live product
data, so nothing sensitive is committed. `DATABASE_URL` still works and is
still better when it is set, so the Render variable is worth adding one day.

## Request budget — so a deploy cannot empty the site again

- `MIN_REQUEST_GAP_MS` is 1200 ms between Amazon requests.
- Searches may send **20** requests per rolling 5-minute window; the
  background board build may send **10**. They have **separate** budgets, so
  the board can never use up the allowance a visitor needs
  (`server/lib/workContext.ts` tells the two apart).
- A refusal triggers a cooldown that starts at 2 minutes and doubles up to
  20 minutes. A successful page resets it.
- The board keeps its previous listings while it is blocked, and each niche
  is refreshed one at a time and published as it lands, so the page is never
  empty mid-rebuild.

## Caching — a deploy no longer means a full re-scrape

- `server/lib/pageCache.ts` caches the **parsed** Amazon results (not the raw
  HTML) in memory, on disk and in Postgres (`amazon_pages`). A search page
  and a product page are cached under `search:<keyword>` and `detail:<ASIN>`.
- `server/lib/scrapeStore.ts` caches whole scrapes in Postgres
  (`scrape_cache`), so a niche survives a deploy.
- `server/lib/live.ts` reads memory → disk → Postgres and falls back on the
  last good result when Amazon refuses, so a search never comes back empty.
- The cache key no longer includes the number of results asked for, so a
  search for six listings reuses a stored scrape of twelve.

## The live site is on the fixed build

The Amazon fix (commit `88b156d`) is live, and the snapshot restore (commit
`88191b0`) was deployed by hand on 4 December 2026 because Render did not
auto-deploy it. `https://rougely.onrender.com` answers with real data:

- `/api/board` → 43 listings across 5 niches, 42 of them with a genuine
  supplier quote.
- `/api/history` → 1801 rank observations, restored from the published
  snapshot on the cold start.
- `/api/snapshot` → JSON with the live board and the live history.

Render's auto-deploy did not fire for the snapshot commits, so the deploy was
triggered from the phone:

1. Open [dashboard.render.com](https://dashboard.render.com) and tap the
   **rougely** service.
2. Tap **Manual Deploy** → **Deploy latest commit**.
3. Wait for the build to finish, then reload https://rougely.onrender.com.

The remote has two branches, `main` and `master`, and Render may be watching
either. `scripts/push-to-github.sh` pushes to both, and `DEPLOY.md` explains
the check.

## Recent work — the board now survives a cold start

The live site looked broken ("nothing is loading") even though
`GET /api/board` returned 200. The cause was a cold-start UX problem, not an
API problem: every Render deploy wipes the instance disk, so `.data/board.json`
was lost and the board had to rebuild through several live scrapes. During
that window the app showed the ordinary empty state ("Start with a live
search"), which looks identical to a broken page.

What changed:

- **Postgres board persistence.** New `board_snapshots` table (id, payload
  JSONB, fetchedAt) in `server/db/schema.ts`, migration
  `drizzle/0001_damp_lyja.sql`. `server/lib/board.ts` reads the disk copy
  first, then Postgres, and writes back after each niche and at the end of a
  rebuild.
- **The board stays on screen.** A refresh no longer blanks the page. Fresh
  listings are merged into the previous board niche by niche: successful
  niches are replaced, niches that failed keep their previous listings.
- **Explicit building state.** The API returns `building: true` when there is
  no data yet, and `app/(tabs)/index.tsx` shows "Building today's board…"
  with skeleton cards instead of the misleading empty state.
- **Degraded Amazon results are not published as a real niche.** A new
  `degraded` flag on `PipelineResult` marks results that came from the
  generic Best Sellers fallback after Amazon rate-limited the keyword search.
  Degraded results never replace a properly refreshed niche.
- **Discover header removed.** `app/(tabs)/_layout.tsx` sets
  `headerShown: false` for the Discover tab. Saved, Compare and Assumptions
  keep their headers.

Commits: `2d1637d` (header), `f4dbcdf` (persistent board + building state).

### Still outstanding in production

`GET https://rougely.onrender.com/api/history` still reports
`"storage":"file"`, so **`DATABASE_URL` is still missing from Render's
environment** and the Postgres persistence is not active in production.

**Next action for the user:** Render → rougely → Environment → add
`DATABASE_URL` (the Neon `neondb` connection string) → save → Manual Deploy.
Then re-check `/api/history` and confirm it says `"storage":"postgres"`, and
confirm the board is still populated after the next deploy.

Do not paste the secret into chat.

## Recent work — Amazon searches work again, and they finish in time

Two bugs were reported: the app showed a gateway error, and pasting an
Amazon URL returned nothing.

### The gateway error

Live scrapes ran for 102–120 seconds, which is longer than the hosting proxy
waits, so Render answered with a gateway error. The scrapes are now bound by
a time budget:

- New `server/lib/deadline.ts` with `remaining`, `expired`, `left` and
  `sleepWithin`. Every wait checks the clock, so no retry pause and no
  request can run past the budget.
- `server/lib/http.ts`, `server/lib/session.ts`, `server/lib/amazon.ts` and
  `server/lib/wholesale.ts` all take a `deadlineMs` and stop retrying once it
  is spent.
- A product code Amazon does not know answers with a 404. That used to be
  retried through all four URL shapes, which took 41 seconds for one bad
  code. A 404 or 400 now ends the attempts immediately.
- `SCRAPE_DEADLINE_MS` in `server/lib/live.ts` is the budget for a
  user-facing search.

### The empty Amazon search

The real cause was not the URL parsing. **Amazon answers a request that has
no session cookie with an error page**, which showed up as "HTTP 503" and an
empty result set. The same address worked in a browser because the browser
already had a session.

- New `ensureSession()` in `server/lib/session.ts`. It fetches one small page
  that hands out Amazon's `session-id` cookie, and the cookie is shared by
  every request. It is refreshed every ten minutes.
- A 503 or 429 answer now throws the session away so the next attempt sets
  up a fresh one.
- `searchAmazon()` tries `https://www.amazon.com/s?k=…` first, which is the
  shape that answers most reliably.

After this, a keyword search returns real listings in 12–14 seconds, a
three-ASIN search returns all three with matched quotes in 6.5 seconds, and
an Amazon URL search returns the product with a matched quote.

### Amazon was blocking the server, not one request

The board build sends about seventy Amazon pages for its five niches, and it
sent them in bursts. Amazon counts requests per address, so the whole server
was put into a block that lasted far longer than the build itself, and every
search came back empty while the block was on.

- `MIN_REQUEST_GAP_MS` in `server/lib/session.ts` puts at least 700 ms
  between two Amazon requests, so Amazon sees a trickle instead of a burst.
- A second refusal in a row raises `AmazonRateLimitedError`, which stops the
  URL-shape rotation. A throttled answer is about the address doing too much,
  not about the shape of the address, so the other shapes would fail the same
  way and only make the block longer.
- `isThrottleRedirect()` recognises Amazon's tiny block page, which arrives
  with a 200 as well as with a 503.
- `noteRateLimited()` starts a 90 second pause. During the pause the server
  answers straight away with a clear message instead of sending requests
  that cannot succeed.
- `server/lib/board.ts` stops the build when the pause is on and keeps the
  listings it already has.

### A product code that does not exist

Amazon answers an unknown product with a 404, and the retry through all four
URL shapes took 41 seconds for one bad code. A 404 or 400 now ends the
attempts immediately, and the message says "B07D5JFXWK is not on Amazon"
instead of showing a raw status code. That request now takes one second.

### Searching by Amazon URL

- The app accepts `/dp/`, `/gp/product/`, `/gp/aw/d/` and `/product/` paths,
  `?asin=`, `?ref=` and `?item=` query values, plain ASINs in either case,
  and several ASINs at once.
- `amzn.to` short links do not contain the product ID, so they are resolved
  on the server (`resolveAsinFromUrl`) and sent as `urls`.
- `server/standalone.ts` accepts `?asins=` and `?urls=`.

### A search a person is waiting for comes first

The background board build and a user search competed for Amazon's request
allowance, which is why a user search sometimes came back empty.

- New `server/lib/scrapeSlot.ts` with `beginUserSearch`, `endUserSearch`,
  `userSearchActive` and `waitForUserSearch`.
- `server/lib/live.ts` marks a search as user-facing and always releases the
  mark in a `finally` block.
- `server/lib/board.ts` waits for a user search to finish before each niche
  and passes `yieldToUserSearch`, so the board stops asking for pages as soon
  as someone starts a search.

### Quote matching was tightened

A $58.99 TV backlight was matched to a $1.89 "USB data sync cord", and then
to a TV repair bar. Both were wrong products with a made up ROI.

- A phrase-scoped quote needs at least two matching words.
- Generic words count in full inside a phrase-scoped quote.
- A quote below 5% of retail is rejected for every quote type.
- `titleSearchPhrases()` builds supplier phrases from the product's own
  title, and `productTypePhrases()` skips quantity words such as "pack".

The Govee TV Backlight now matches a genuine LED strip light from
`Shenzhen Topledvision Lighting Co., Ltd.` at about 6% of retail.

### Quote matching was compared by length — DONE

The LED strip niche showed absurd returns: a 100 foot strip at $17.99 was
matched with a quote of $4.50, which is the price of a 5 metre roll. The
goods cost was six times too small, so the ROI came back as a four-figure
number. The same $4.50 quote was attached to a 16.4 foot strip and to a 200
foot strip as well, because nothing in the matching ever looked at the
length.

What changed:

- `server/lib/specs.ts` reads the length, the pack size, the voltage and the
  type of light out of both titles. "200 ft (2 Rolls of 100 ft)" is 60.96 m
  in total, "16.4ft 2 Pack" is 10 m, and "5 Meters" on a supplier page is
  5 m.
- A quote is only used when the two descriptions do not contradict each
  other. A 24V strip is not a 12V strip, and an RGBIC strip is not served by
  an RGB-only strip.
- The price is put on the listing's own length before the ROI is worked out.
  A supplier quotes either one piece ("a 5 m roll for $4.50") or one metre
  ("$1.35 per metre"), so both readings are worked out and the dearer one
  that still passes the price check is kept.
- A quote whose price works out to less than $0.15 a metre is refused: that
  is not a price for one metre, it is a price for something else.
- When the lengths cannot be compared at all there is no quote, and no ROI.
- The supplier search now includes the length ("30m strip light"), because a
  supplier sells LED strip by the roll and a plain search returns a 5 metre
  roll.
- `QUOTE_VERSION` marks a listing with the rules that produced its quote. A
  board or a cached scrape from before the change is stripped of its quotes
  rather than shown, so the old numbers never appear again.

The 100 foot strip now matches a genuine 30 m quote at $5.04 from
`Forelux Lighting Technology Co., Ltd.` — the same length, so the ROI is
25% instead of a made up number.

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
- **Discover tab header removed**, so the first screen starts with the hero
  instead of an empty bar.
- **"Building today's board…" state** replaces the misleading empty state
  while the first board is being built, with skeleton cards and an
  explanation of what is happening.
- **Readable colours in light mode.** `constants/theme.ts` now carries
  theme-aware text tones (`accentText`, `accentFill`, `onAccent`, `goodText`,
  `warnText`, `badText`, `bronzeText`) instead of the raw logo palette being
  used for text. The old palette green on a white card was hard to read.
- **One type scale.** `constants/theme.ts` exports a `type` scale (display,
  title, section, body, small, caption, label, overline) that the shared UI
  and the cards now use, so headings and labels match across screens.
- **Not-found page** follows the theme instead of being hard-coded dark.
- **Onboarding modal** scrolls on a small phone, has a softer backdrop in
  light mode, and states plainly that ROI is never guessed.
- **Saved and Compare now say what happened.** Saved products are stored by
  id on the device. If the live catalogue has moved on, an id no longer
  resolves and the shortlist used to look silently empty. Both screens now
  report how many entries are missing and offer a refresh, instead of
  pretending nothing was saved.

- **Product detail screen** uses the same type scale, and a product that is
  no longer in the live results now shows a proper empty state with a way
  back to the board, instead of a paragraph and a bare link.
- **The server says when the database is missing.** On start it logs a
  warning if `DATABASE_URL` is not set, and `GET /api/history` now reports
  the board storage too, so the fix can be confirmed from a phone:

  ```json
  {"storage":"postgres","board":{"storage":"postgres","items":60,"niches":5}}
  ```

Still worth doing:

- The Compare table is a horizontal scroll on a phone; a stacked layout
  would read better.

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

## Next moves, in order

1. **Set `DATABASE_URL` on Render and redeploy** (the user's action, from the
   phone). The value is the Neon connection string already in the local
   `.env`; it must never be pasted into chat. This is now optional rather
   than required: the published snapshot already restores the board and the
   history after a deploy, so the site is never empty. With the variable set,
   the history is also written continuously instead of being published once
   an hour.
   Then confirm:
   ```bash
   curl -s "https://rougely.onrender.com/api/history"   # expect "storage":"postgres"
   curl -s "https://rougely.onrender.com/api/board" | head -c 400
   ```
2. Confirm the deployed build uses the fixed user-agent. If `/api/board`
   still says "Amazon is rate-limiting requests from the server right now",
   the old build is live: trigger **Manual Deploy → Deploy latest commit**.
3. Once history survives, confirm the card momentum labels read real
   "Rising"/"Falling" from `trendBasis: history`. Peer-relative labels
   ("Above peers") are only a fallback when there is no comparison point.
4. Plan the iPhone app path (Expo/EAS/TestFlight) and decide on API auth and
   rate limiting before the API is used broadly from phones.
5. Product detail screen: typography pass and a loading state.
6. Compare table: a stacked layout for phones instead of a horizontal
   scroll.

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
