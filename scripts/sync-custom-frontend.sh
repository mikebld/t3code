#!/usr/bin/env bash
# Syncs the custom frontend with the T3 Code release that is installed on this Mac.
#
#   start [tag]   merge the installed version (or tag) in a separate worktree
#   verify        install, check, build and test that worktree
#   deploy        commit, swap the build into the live apps/web/dist and push; safe to run again
#   rollback      put the previous build back
#
# start exits 0 with "Up to date" when there is nothing to do, and 2 when conflicts need resolving.
# The live checkout and build stay untouched until deploy.
set -euo pipefail

BRANCH="custom-frontend"
APP_PLIST="/Applications/T3 Code (Nightly).app/Contents/Info.plist"
VERSION_FILE="apps/web/src/customFrontend.ts"
STATE_DIR="$HOME/.local/state/t3-custom-frontend"

# The live checkout, also when this runs from the sync worktree.
LIVE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
SYNC="$(dirname "$LIVE")/t3code-sync"

if [[ -f "$HOME/.config/vite-plus/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.config/vite-plus/env"
fi

fail() {
  echo "$1" >&2
  exit 1
}

version_in() { sed -n 's/.*SYNCED_T3_VERSION = "\(.*\)".*/\1/p' "$1/$VERSION_FILE"; }

require_live_branch() {
  [[ "$(git -C "$LIVE" branch --show-current)" == "$BRANCH" ]] || fail "$LIVE is not on $BRANCH."
  [[ -z "$(git -C "$LIVE" status --porcelain)" ]] || fail "$LIVE has uncommitted changes."
}

require_sync() {
  [[ -d "$SYNC" ]] || fail "No sync in progress. Run: $0 start"
  [[ -z "$(git -C "$SYNC" diff --name-only --diff-filter=U)" ]] || fail "$SYNC has unresolved conflicts."
}

start() {
  local version="${1:-}"
  version="${version#v}"
  if [[ -z "$version" ]]; then
    version="$(defaults read "$APP_PLIST" CFBundleShortVersionString)"
  fi
  # Before the version check: a deploy that stopped halfway has already moved the version.
  [[ ! -e "$SYNC" ]] || fail "A sync is already in progress in $SYNC. Finish it with verify and deploy."

  git -C "$LIVE" fetch upstream tag "v$version" --no-tags
  # Also true for an app older than a frontend that was synced ahead.
  if git -C "$LIVE" merge-base --is-ancestor "v$version" "$BRANCH"; then
    echo "Up to date with $version."
    return
  fi
  require_live_branch
  git -C "$LIVE" worktree add --detach "$SYNC" "$BRANCH"
  cd "$SYNC"
  # Merge, not rebase: a rebase replays every custom commit and repeats conflicts already resolved here.
  git -c merge.renameLimit=20000 merge --no-commit --no-ff "v$version" || true
  git rev-parse -q --verify MERGE_HEAD >/dev/null || fail "The merge did not start."
  sed -i '' "s/SYNCED_T3_VERSION = \".*\"/SYNCED_T3_VERSION = \"$version\"/" "$VERSION_FILE"
  if [[ -n "$(git diff --name-only --diff-filter=U)" ]]; then
    echo "Merged $version into $SYNC with conflicts in:"
    git diff --name-only --diff-filter=U
    exit 2
  fi
  echo "Merged $version into $SYNC without conflicts."
}

run_step() {
  local name="$1"
  shift
  if "$@" >"$STATE_DIR/logs/$name.log" 2>&1; then
    echo "pass  $name"
  else
    echo "FAIL  $name  $STATE_DIR/logs/$name.log"
    return 1
  fi
}

verify() {
  require_sync
  mkdir -p "$STATE_DIR/logs"
  rm -f "$STATE_DIR/verified"
  cd "$SYNC"
  git add -A
  run_step install pnpm install --frozen-lockfile
  # A failed build must not leave an older one behind to deploy.
  rm -rf apps/web/dist

  local failed=0
  run_step check npx vp run check &
  local check=$!
  cd apps/web
  run_step build npx vp build &
  local build=$!
  wait "$check" || failed=1
  wait "$build" || fail "The build failed, so there is nothing to deploy."
  run_step unit npx vp test run --project unit || failed=1
  run_step browser npx vp test run --project browser || failed=1

  git -C "$SYNC" write-tree >"$STATE_DIR/verified"
  return "$failed"
}

deploy() {
  require_sync
  require_live_branch
  git -C "$SYNC" add -A
  # Tests can fail for reasons outside this frontend, so whoever deploys judges verify's result.
  [[ "$(git -C "$SYNC" write-tree)" == "$(cat "$STATE_DIR/verified" 2>/dev/null)" ]] ||
    fail "The worktree changed since verify. Run: $0 verify"
  if git -C "$SYNC" rev-parse -q --verify MERGE_HEAD >/dev/null ||
    ! git -C "$SYNC" diff --cached --quiet; then
    git -C "$SYNC" commit --quiet -m "chore: sync the custom frontend with v$(version_in "$SYNC")"
  fi
  [[ "$(git -C "$SYNC" rev-parse "HEAD^{tree}")" == "$(cat "$STATE_DIR/verified")" ]] ||
    fail "A commit hook changed the files. Run: $0 verify"
  git -C "$LIVE" merge --ff-only "$(git -C "$SYNC" rev-parse HEAD)"

  # Skipped when a repeated deploy finds its own build live, so rollback keeps the older one.
  if ! cmp -s "$SYNC/apps/web/dist/index.html" "$LIVE/apps/web/dist/index.html"; then
    rsync -a --delete "$LIVE/apps/web/dist/" "$STATE_DIR/previous-dist/"
  fi
  swap_dist "$SYNC/apps/web/dist"
  git -C "$LIVE" worktree remove "$SYNC"
  echo "Live: $(version_in "$LIVE"). Undo the build with: $LIVE/scripts/sync-custom-frontend.sh rollback"
  git -C "$LIVE" push origin "$BRANCH"
}

# The app reloads when index.html changes, so the files it loads must already be there.
swap_dist() {
  rsync -a --exclude=/index.html "$1/" "$LIVE/apps/web/dist/"
  cp "$1/index.html" "$LIVE/apps/web/dist/index.html"
  rsync -a --delete --exclude=/index.html "$1/" "$LIVE/apps/web/dist/"
}

rollback() {
  [[ -f "$STATE_DIR/previous-dist/index.html" ]] || fail "No previous build to restore."
  swap_dist "$STATE_DIR/previous-dist"
  echo "Restored the previous build. The branch is unchanged."
}

case "${1:-}" in
  start | verify | deploy | rollback) "$@" ;;
  *) fail "Usage: $0 start [tag] | verify | deploy | rollback" ;;
esac
