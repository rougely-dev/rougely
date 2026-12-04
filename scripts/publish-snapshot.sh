#!/usr/bin/env bash
# Publish the live board and rank history to the `data-snapshots` branch.
#
# The server reads that branch back on a cold start, so the site comes back
# with the same listings and trends after a deploy, even when the host wipes
# the disk and no database is configured.
#
# This mirrors what .github/workflows/publish-snapshot.yml does. It is used
# when the scheduled action has not run yet or is delayed.
#
# Usage: ./scripts/publish-snapshot.sh [site-url]

set -euo pipefail

SITE_URL="${1:-https://rougely.onrender.com}"
KEY="$HOME/.ssh/id_ed25519_rougely"
KNOWN_HOSTS="$HOME/.ssh/known_hosts_rougely"
REPO_URL="git@github.com:rougely-dev/rougely.git"
WORK="$(mktemp -d)"

cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

if [[ ! -f "$KEY" ]]; then
  echo "error: deploy key $KEY is missing" >&2
  exit 1
fi

echo "==> reading the live snapshot from $SITE_URL"
curl -sSL --max-time 120 --retry 4 --retry-delay 15 \
  "$SITE_URL/api/snapshot" -o "$WORK/snapshot.json"

node -e '
  const fs = require("fs");
  const zlib = require("zlib");
  const raw = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const board = raw && raw.board;
  const history = Array.isArray(raw && raw.history) ? raw.history : [];
  if (!board || !Array.isArray(board.opportunities) || !board.opportunities.length) {
    console.error("error: the live snapshot has no board, nothing was published.");
    process.exit(1);
  }
  const write = (name, value) =>
    fs.writeFileSync(
      process.argv[2] + "/" + name + ".json.gz",
      zlib.gzipSync(Buffer.from(JSON.stringify(value), "utf8"), { level: 9 }),
    );
  write("board", board);
  write("history", history);
  console.log(
    `board: ${board.opportunities.length} listings, history: ${history.length} observations`,
  );
' "$WORK/snapshot.json" "$WORK"

echo "==> rebuilding the data-snapshots branch"
SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$KNOWN_HOSTS"
git -c core.sshCommand="$SSH_COMMAND" clone --quiet "$REPO_URL" "$WORK/repo"
cd "$WORK/repo"
git config core.sshCommand "$SSH_COMMAND"
git config user.name "Rougely Bot"
git config user.email "bot@rougely.dev"
git checkout --orphan data-snapshots
git rm -rf --cached . >/dev/null 2>&1 || true
find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p data
cp "$WORK/board.json.gz" "$WORK/history.json.gz" data/
git add -f data/board.json.gz data/history.json.gz
git commit -q -m "Publish the live board and rank history"
git push --quiet origin HEAD:refs/heads/data-snapshots --force

echo
echo "published."
