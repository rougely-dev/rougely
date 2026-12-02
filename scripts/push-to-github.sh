#!/usr/bin/env bash
# Push Rougely to a GitHub repository using a Personal Access Token.
# Usage: ./scripts/push-to-github.sh <repo-url> <username> <token>
# Example: ./scripts/push-to-github.sh https://github.com/you/rougely you ghp_xxx

set -euo pipefail

REPO_URL="${1:?repo url required}"
USERNAME="${2:?username required}"
TOKEN="${3:?token required}"

if [[ "$REPO_URL" != *github.com* ]]; then
  echo "error: repo url must be a github.com url" >&2
  exit 1
fi

cd "$(dirname "$0")/.."

echo "==> setting remote"
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

echo "==> committing any pending changes"
git add -A
if ! git diff --cached --quiet; then
  git commit -m "Update Rougely"
fi

echo "==> pushing to main"
git push -u origin HEAD:refs/heads/main

echo
echo "done. next: connect the repo on render.com"
