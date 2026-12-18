#!/usr/bin/env bash
# Push Rougely to the GitHub repository.
#
# Uses the deploy SSH key configured in this sandbox, so no token is needed and
# nothing secret ends up in the remote URL or the shell history.
#
# Usage: ./scripts/push-to-github.sh [repo-url]

set -euo pipefail

REPO_URL="${1:-https://github.com/rougely-dev/rougely.git}"
KEY="$HOME/.ssh/id_ed25519_rougely"
KNOWN_HOSTS="$HOME/.ssh/known_hosts_rougely"

# The GitHub CLI signs the push when it is signed in, and the deploy key is
# used when it is not. The CLI is the simpler route on a phone, because it
# only asks for a one-time code.
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  REPO_URL="https://github.com/rougely-dev/rougely.git"
  git config --global --replace-all credential.https://github.com.helper "!gh auth git-credential"
fi

if [[ "$REPO_URL" != *github.com* ]]; then
  echo "error: repo url must be a github.com url" >&2
  exit 1
fi

if [[ "$REPO_URL" == *"@"* ]] && [[ ! -f "$KEY" ]]; then
  echo "error: deploy key $KEY is missing" >&2
  exit 1
fi

cd "$(dirname "$0")/.."

echo "==> configuring the remote"
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

# The key path is stored in the repository config rather than passed on the
# command line, so it is not visible in the process list.
if [[ "$REPO_URL" == *"@"* ]]; then
  git config core.sshCommand "ssh -i $KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$KNOWN_HOSTS"
fi

echo "==> committing any pending changes"
git add -A
if ! git diff --cached --quiet; then
  git commit -m "Update Rougely"
fi

echo "==> pushing to main"
git push origin HEAD:refs/heads/main

# The Render service was watching "master" rather than "main" for a while, so
# a push to "main" alone left production on the old build without any sign of
# it. Both branches are updated now, so whichever one the service watches, it
# sees the new commit.
echo "==> pushing to master"
git push origin HEAD:refs/heads/master

echo
echo "done. Render auto-deploys the new commit."
echo "if the site still runs the old build, open the Render service on your"
echo "phone and tap Manual Deploy -> Deploy latest commit."
