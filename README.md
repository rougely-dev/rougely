<div align="center">

<img src="assets/images/logo.png" alt="Rougely" width="140" />

# Rougely

**Live Amazon demand matched to real wholesale quotes, ranked by true landed-cost ROI.**

[Open the live app →](https://rougely.onrender.com)

</div>

> **Next round of work** is planned in [NOTES.md](NOTES.md).

---

## What it does

Rougely finds Amazon products that are gaining sales momentum, matches each one
against a genuine wholesale quote from a Chinese supplier, and ranks the
results by **real** ROI — not a guess.

Every number on screen comes from live data:

- **Amazon** — live search results, prices, monthly sales estimates, ratings,
  review counts and Best Sellers Rank.
- **Made-in-China** — real supplier quotes, including unit price, MOQ and the
  supplier company name.
- **Landed cost** — wholesale price plus shipping, FBA fee, duty and prep
  cost, using assumptions you can change and see instantly.

If there is no genuine quote for a product, no ROI is shown. Nothing is
invented or back-filled.

## Features

- **Roguely Picks** on the landing page: a single canonical board of today's
  30 best-ROI opportunities, built from five seed niches and ranked by true
  landed-cost ROI, the same for every visitor
- Live keyword search across any Amazon category, or paste an ASIN / Amazon URL
- Upload a CSV of ASINs to analyse a product list
- Sort by highest ROI, highest sales volume, lowest competition, best growth
  trend or highest monthly profit
- Filters for ROI, Amazon price, monthly sales and competition
- Product detail pages with the full cost breakdown
- Saved products and side-by-side comparison
- Adjustable cost assumptions with instant recalculation
- Dark and light themes, responsive from phone to desktop

## Try it

Open [rougely.onrender.com](https://rougely.onrender.com). The landing page
shows Roguely Picks straight away, and you can search any keyword yourself.

## How it is built

A single Node process serves both the exported web app and the live data API,
so there is nothing else to configure or run.

```
app/            Expo Router screens (Discover, Saved, Compare, Assumptions)
components/     Reusable cards and shared UI
lib/            ROI maths, API client, app state
server/
  standalone.ts Production server: static web app + /api/board + /api/opportunities
  scraper.ts    Development-only scraper service
  db/           Postgres schema and connection for the stored rank history
  lib/          Amazon session, parsing, wholesale matching, caching, daily board
```

### Running it locally

```bash
npm ci --legacy-peer-deps
npm run build     # exports the web app and bundles the server
npm run start     # listens on PORT (default 8080)
```

For development with hot reload:

```bash
bun install
bun run dev       # Expo on :4000, scraper on :4100
```

### Endpoints

| Route | Purpose |
| --- | --- |
| `/` | The dashboard |
| `/api/board` | The daily board: today's best opportunities, built from five seed niches |
| `/api/opportunities?keyword=...&limit=12` | Live opportunities |
| `/api/opportunities?asins=B0...,B0...` | Opportunities for specific ASINs |
| `/health` | Health check, used by the host and the keep-awake workflow |
| `/api/history` | How much rank history is stored, and where it is stored |

### The rank history

"Rising" and "Falling" are only meaningful when they are compared against
something that happened earlier. Every scrape stores the rank and monthly
units of each listing in Postgres, so the momentum on a card is a real
comparison against an earlier snapshot instead of a guess.

* The table lives in `server/db/schema.ts` and is created by
  `npm run db:migrate`.
* `DATABASE_URL` selects the database. Without it the server falls back to a
  local file, which is fine for development but is wiped on every deploy on
  Render's free tier.
* A snapshot only counts as a comparison point once it is at least two hours
  old, so two refreshes minutes apart never look like a trend.
* Snapshots older than 30 days are pruned.

## Notes on the live data

Amazon protects its pages with a proof-of-work interstitial and rate limits by
IP. `server/lib/session.ts` solves the challenge and reuses the session, and
the pipeline falls back to the last successful result when a scrape is
throttled, so the dashboard is never empty. If you see a rate-limiting
notice, prices, sales and ROI are still live — only some extra detail fields
could not be refreshed.

Render's free tier puts the service to sleep after 15 minutes of inactivity,
so the first request after a sleep takes roughly a minute. A scheduled GitHub
Actions workflow (`.github/workflows/keep-awake.yml`) pings the health endpoint
every 10 minutes to keep it warm.

## Deploying your own copy

See [DEPLOY.md](DEPLOY.md) for the free hosting options and step-by-step
instructions. Render, Railway, Fly.io and Koyeb all have a free tier that is
enough for this app, and `Dockerfile`, `render.yaml`, `railway.json`,
`fly.toml` and `koyeb.yaml` are included.

The only environment variable that has to be set is `DATABASE_URL`, the
Postgres connection string for the rank history. Without it the app still
runs, but the momentum history resets on every deploy.

## Licence

MIT
