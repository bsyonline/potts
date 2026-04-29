#!/usr/bin/env bash
# reset-potts-spaces.sh
# Resets the potts-spaces demo repo to its initial state:
#   - GitHub issues: all pipeline labels removed, replaced with pipeline:todo
#   - GitHub remote: main branch reset to init commit (6118883, .gitignore only)
#   - GitHub remote: feature branches deleted
#   - Local workspace: checked out to main, local feature branches deleted
#   - SQLite task store: all task records cleared
#
# Usage: bash scripts/reset-potts-spaces.sh [--dry-run]
#
# Requires: gh CLI (authenticated), git, sqlite3

set -euo pipefail

REPO="bsyonline/potts-spaces"
WORKSPACE="/Users/rolex/Dev/workspace/ai/potts-spaces"
SQLITE_DB="/Users/rolex/Dev/workspace/ai/potts/.potts/coordinator.sqlite"
INIT_COMMIT="6118883e556a8ea4240f9f1599c6ae50058fa96b"

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
  echo "⚠️  DRY RUN — no changes will be made"
fi

run() {
  if $DRY_RUN; then
    echo "  [dry-run] $*"
  else
    "$@"
  fi
}

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Potts-spaces reset script"
echo "  Repo:      $REPO"
echo "  Workspace: $WORKSPACE"
echo "  DB:        $SQLITE_DB"
echo "  Init:      $INIT_COMMIT"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# ── 0. Confirm ──────────────────────────────────────────────
if ! $DRY_RUN; then
  read -r -p "This will DESTRUCTIVELY reset $REPO. Continue? [y/N] " confirm
  if [[ "$(echo "$confirm" | tr '[:upper:]' '[:lower:]')" != "y" ]]; then
    echo "Aborted."
    exit 0
  fi
fi

# ── 1. Reset GitHub issues labels ───────────────────────────
echo "1. Resetting issue labels..."

PIPELINE_LABELS=$(gh label list --repo "$REPO" --json name --limit 100 \
  | python3 -c "import json,sys; print(','.join(x['name'] for x in json.load(sys.stdin) if x['name'].startswith('pipeline:') and x['name'] != 'pipeline:todo'))")

# Collect both open and closed issues
ALL_ISSUES=$(gh issue list --repo "$REPO" --state all --json number,state --limit 100 \
  | python3 -c "import json,sys; print(' '.join(str(x['number'])+':'+x['state'] for x in json.load(sys.stdin)))")

for entry in $ALL_ISSUES; do
  num="${entry%%:*}"
  state="${entry##*:}"
  echo "  Issue #$num ($state): resetting to pipeline:todo"

  if $DRY_RUN; then
    [[ "$state" == "closed" ]] && echo "  [dry-run] gh issue reopen $num --repo $REPO"
    echo "  [dry-run] gh issue edit $num --repo $REPO --remove-label ... --add-label pipeline:todo"
  else
    # Reopen if closed
    if [[ "$state" == "closed" ]]; then
      gh issue reopen "$num" --repo "$REPO"
    fi
    # Remove all existing pipeline: labels
    if [[ -n "$PIPELINE_LABELS" ]]; then
      gh issue edit "$num" --repo "$REPO" --remove-label "$PIPELINE_LABELS" 2>/dev/null || true
    fi
    # Add pipeline:todo
    gh issue edit "$num" --repo "$REPO" --add-label "pipeline:todo"
    echo "  ✓ Issue #$num reset to pipeline:todo"
  fi
done

# ── 2. Local workspace: checkout main, clean local branches ──
echo ""
echo "2. Resetting local workspace..."

cd "$WORKSPACE"

run git fetch origin
run git checkout main
run git reset --hard origin/main

# Delete local feature branches (all branches starting with issue-)
LOCAL_FEATURE_BRANCHES=$(git branch | grep -E '^\s*(issue-|agent/)' | tr -d ' ' || true)
if [[ -n "$LOCAL_FEATURE_BRANCHES" ]]; then
  for branch in $LOCAL_FEATURE_BRANCHES; do
    echo "  Deleting local branch: $branch"
    run git branch -D "$branch"
  done
else
  echo "  No local feature branches to delete"
fi

# ── 3. Force-push main to init commit ────────────────────────
echo ""
echo "3. Force-pushing main to init commit ($INIT_COMMIT)..."

if $DRY_RUN; then
  echo "  [dry-run] git push --force-with-lease origin $INIT_COMMIT:refs/heads/main"
else
  git push --force-with-lease origin "${INIT_COMMIT}:refs/heads/main"
  git reset --hard "$INIT_COMMIT"
  echo "  ✓ main reset to init commit"
fi

# ── 4. Delete remote feature branches ────────────────────────
echo ""
echo "4. Deleting remote feature branches..."

REMOTE_BRANCHES=$(git ls-remote --heads origin \
  | awk '{print $2}' \
  | sed 's|refs/heads/||' \
  | grep -E '^(issue-|agent/)' || true)

if [[ -n "$REMOTE_BRANCHES" ]]; then
  for branch in $REMOTE_BRANCHES; do
    echo "  Deleting remote branch: $branch"
    run git push origin --delete "$branch"
  done
else
  echo "  No remote feature branches to delete"
fi

# ── 5. Clear SQLite task store ────────────────────────────────
echo ""
echo "5. Clearing SQLite task store..."

if [[ -f "$SQLITE_DB" ]]; then
  if $DRY_RUN; then
    COUNT=$(sqlite3 "$SQLITE_DB" "SELECT COUNT(*) FROM tasks;")
    echo "  [dry-run] Would delete $COUNT task records from $SQLITE_DB"
  else
    COUNT=$(sqlite3 "$SQLITE_DB" "SELECT COUNT(*) FROM tasks;")
    sqlite3 "$SQLITE_DB" "DELETE FROM tasks;"
    echo "  ✓ Deleted $COUNT task records"
  fi
else
  echo "  DB not found, skipping"
fi

# ── Done ──────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if $DRY_RUN; then
  echo "  DRY RUN complete — no changes were made"
else
  echo "  ✓ Reset complete!"
  echo ""
  echo "  Next steps:"
  echo "    1. Restart the Potts app (npm run app:dev)"
  echo "    2. Click 'Sync' in Issues view to refresh"
  echo "    3. Click 'Run workflow' to start the pipeline"
fi
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
