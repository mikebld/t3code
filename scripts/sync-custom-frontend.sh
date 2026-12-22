#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PLIST="/Applications/T3 Code (Nightly).app/Contents/Info.plist"
BRANCH="custom-frontend"

if [[ -f "$HOME/.config/vite-plus/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.config/vite-plus/env"
fi

cd "$REPO_ROOT"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean. Commit or stash changes first." >&2
  exit 1
fi

current_branch="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$current_branch" != "$BRANCH" ]]; then
  echo "Switching to $BRANCH (was $current_branch)..."
  git checkout "$BRANCH"
fi

echo "Fetching upstream tags..."
git fetch upstream --tags

if [[ "${1:-}" == "--main" ]]; then
  git fetch upstream main
  TARGET_REF="upstream/main"
elif [[ -n "${1:-}" ]]; then
  TARGET_REF="$1"
else
  if [[ ! -f "$APP_PLIST" ]]; then
    echo "Could not find $APP_PLIST. Pass a target git tag or --main explicitly." >&2
    exit 1
  fi
  app_version="$(defaults read "$APP_PLIST" CFBundleShortVersionString)"
  TARGET_REF="v${app_version}"
fi

if ! git rev-parse --verify "${TARGET_REF}^{commit}" >/dev/null 2>&1; then
  echo "Target ref not found in git: $TARGET_REF" >&2
  exit 1
fi

lock_before="$(git rev-parse HEAD:pnpm-lock.yaml 2>/dev/null || true)"
echo "Merging $TARGET_REF into $BRANCH..."
# Merge, not rebase: a rebase replays every custom commit and repeats conflicts already resolved here.
git -c merge.renameLimit=20000 merge --no-edit "$TARGET_REF"
lock_after="$(git rev-parse HEAD:pnpm-lock.yaml 2>/dev/null || true)"

if [[ "$lock_before" != "$lock_after" ]]; then
  echo "pnpm-lock.yaml changed; installing dependencies..."
  vp i
fi

echo "Building apps/web/dist..."
(cd "$REPO_ROOT/apps/web" && vp build)

echo "Done. $TARGET_REF is merged into the custom frontend and built at $REPO_ROOT/apps/web/dist."
echo "Push with: git push origin $BRANCH"
