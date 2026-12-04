# Deploying Rougely for free

The app is a single Node process: it serves the exported web app **and** the
live data API from the same port, so there is nothing else to configure.

```bash
npm ci --legacy-peer-deps
npm run build     # exports the web app and bundles the server
npm run start     # listens on PORT (default 8080)
```

Bun works just as well if you prefer it, but the production build uses
`esbuild` and plain Node so it runs on any host that only offers Node.

## If the build fails with "bun run build:web"

Some hosts detect Bun from a `bun.lock` file and then try to build with Bun.
The repository deliberately does not commit `bun.lock`, so the host picks
Node instead. If you ever add it back, delete it before pushing:

```bash
git rm --cached bun.lock && rm bun.lock
```

## The free options

All of these have a free tier that is enough for this app. Pick whichever
one you are happy to sign up for.

| Platform | Free tier | How long it stays up | Notes |
| --- | --- | --- | --- |
| **Render** | One free web service | Sleeps after 15 min idle, wakes in ~1 min | Easiest. `render.yaml` is included. |
| **Railway** | $5 credit per month | Stays up | `railway.json` and a `Dockerfile` are included. |
| **Fly.io** | Small allowance | Stays up | `fly.toml` is included. |
| **Koyeb** | One free web service | Sleeps after 1 hour idle | `koyeb.yaml` is included. |
| **Oracle Cloud** | Always-free VM | Always up | Most generous, but the signup needs a card. |

## One thing to add on Render (do this from your phone, optional)

Render wipes the instance disk on every deploy. The published snapshot now
covers that: an hourly GitHub Action commits the live board and the live rank
history to the `data-snapshots` branch of the repository, and the server reads
them back on a cold start. The site is therefore never empty after a deploy,
and **no dashboard access is needed for that**.

Adding `DATABASE_URL` is still worth it, because it makes the history
continuous rather than published once an hour. It is the one remaining manual
step:

1. Open [dashboard.render.com](https://dashboard.render.com) on your phone and
   tap the **rougely** service.
2. **Environment** → **Add Environment Variable**.
   - Key: `DATABASE_URL`
   - Value: the Neon connection string, copied from the Neon console. It
     starts with `postgresql://` and ends with `?sslmode=require`.
3. Tap **Save**, then **Manual Deploy** → **Deploy latest commit**.

Check it worked by opening this in the phone browser:

```
https://rougely.onrender.com/api/history
```

It should read:

```json
{"storage":"postgres","asins":…,"snapshots":…,"board":{"storage":"postgres",…}}
```

If it still says `"storage":"file"`, the environment variable was not saved or
the service has not been redeployed yet. The server also prints a warning in
its logs when `DATABASE_URL` is missing, so check the **Logs** tab.

Do not paste the connection string into a chat window. It is a password.

## How the published snapshot works

- `.github/workflows/keep-awake.yml` runs every 10 minutes **and on every push
  to `main`**. It pings the health endpoint so the free instance stays warm,
  and in the same run it reads `https://rougely.onrender.com/api/snapshot` and
  commits the result to the `data-snapshots` branch as two gzipped files:
  `data/board.json.gz` and `data/history.json.gz`.
  The push trigger matters because GitHub's scheduler on a free account can
  skip runs for hours, while a push always fires.
- `.github/workflows/publish-snapshot.yml` is a second publisher on its own
  schedule, so one broken workflow cannot leave the snapshot stale.
- `scripts/publish-snapshot.sh` publishes the snapshot from a laptop, which is
  handy right after a deploy.
- `server/lib/snapshot.ts` reads those two files back. The server restores
  them on start-up, before the background rebuild begins, so the board and the
  trends are on screen immediately.
- The snapshot holds live product data only. The repository is public and no
  secret is involved anywhere in this flow, which is why it works without
  touching the Render dashboard.

To try it without the network, point the server at a copy of the snapshot:

```bash
SNAPSHOT_BASE_URL=http://localhost:8132 npm start
```

## If the site loads but the board is empty

The board is served from Postgres when `DATABASE_URL` is set, from the instance
disk otherwise, and from the published snapshot when neither has it. So the
board should never be empty, and if it is, something else is wrong.

Two messages mean different things:

- "The daily board is still being built…" — nothing is stored yet, or the
  build is still running.
- "Amazon is rate-limiting requests from the server right now." — Amazon is
  refusing the server. The server then serves the last board it had, so the
  page is never blank.

The second one used to happen on every request. The cause was the browser
identity the server sent to Amazon: the Windows Chrome string is answered with
a captcha page, while a Safari string is answered with the real page.
`server/lib/http.ts` now sends the Safari string.

## Doing it from a phone (no laptop)

1. In the GitHub mobile app or on github.com, tap **New repository**. Name it
   `rougely`, keep it public, and do not tick "add a README" (the code already
   has a history).
2. Give the assistant the repository URL. The code is pushed with
   `scripts/push-to-github.sh`.
3. Create the free Render service as described above.

### Access for the assistant to push changes

The assistant needs write access to the repository. An **SSH deploy key** is
the best option, because it never expires and there is no token to leak.

On a computer:

```bash
ssh-keygen -t ed25519 -C "rougely-deploy"
cat ~/.ssh/id_ed25519.pub
```

Then paste that public key into **Settings → SSH and GPG keys → New SSH key**
on GitHub, or into the repository's **Settings → Deploy keys → Add deploy
key** with **Allow write access** ticked to scope it to that one repository.

A fine-grained personal access token with **Contents: read and write** on the
repository also works, but it expires and has to be deleted afterwards.

### Render (simplest)

1. Push this repository to GitHub.
2. Go to [dashboard.render.com](https://dashboard.render.com) and create a
   **Web Service** from the repository.
3. Render reads `render.yaml` and fills in the rest.

Or with the CLI:

```bash
render blueprint launch
```

### Railway

```bash
railway init
railway up
```

### Fly.io

```bash
fly launch --no-deploy --copy-config
fly deploy
```

### Docker, anywhere

```bash
docker build -t rougely .
docker run -p 8080:8080 rougely
```

## Notes about the free tiers

- **Sleeping services.** Render and Koyeb stop the machine when nobody is
  using it. The first request after a sleep takes about 30 seconds while the
  service boots. The server warms the default keyword up in the background as
  soon as it starts, so the dashboard is normally ready by the time someone
  opens it.
- **Ephemeral disk.** The live data cache is written to `.data/scrape-cache`.
  On a free tier that folder is wiped when the service restarts, which only
  means the next search scrapes Amazon again from scratch. The rank history
  and the published board are kept in Postgres instead, so they survive a
  deploy — see the section above on setting `DATABASE_URL`.
- **One machine at a time.** Do not run the separate `server/scraper.ts`
  process in production. The production server scrapes Amazon itself.

## Amazon rate limiting

Amazon limits how fast a single IP can be scraped, and it regularly asks for
a proof-of-work check. The scraper handles both, and it falls back to the
last successful result when a scrape fails, so the dashboard is never empty.
`server/lib/session.ts` holds that logic.

If the data ever stops updating, that is almost always Amazon throttling the
host's IP address rather than a bug in the app.

Three things keep the scraper inside Amazon's allowance:

- **A session cookie.** Amazon answers a request that has no session with an
  error page, which looks exactly like a rate limit. `ensureSession()` sets
  the session up once and shares it.
- **A gap between requests.** Amazon counts requests per address, so
  `MIN_REQUEST_GAP_MS` in `server/lib/session.ts` keeps at least 700 ms
  between two requests.
- **A pause after a refusal.** When Amazon refuses a request, the server
  waits 90 seconds instead of trying again, because retrying only makes the
  block longer.

## If a push does not reach the live site

The site is built from GitHub, so a push only goes live after Render builds
it. Sometimes it does not pick the push up on its own.

Check from the phone:

1. Open [github.com/rougely-dev/rougely](https://github.com/rougely-dev/rougely)
   and confirm the newest commit is on **both** `main` and `master`.
   `scripts/push-to-github.sh` pushes to both, because the Render service has
   watched `master` as well as `main`.
2. Open [dashboard.render.com](https://dashboard.render.com) and tap the
   **rougely** service.
3. Tap **Manual Deploy** → **Deploy latest commit**.

To check which build is running, open:

```
https://rougely.onrender.com/api/opportunities?asins=B0CHS2BGHY
```

A build that is up to date has no `toUpperCase` error in the `errors` list.
