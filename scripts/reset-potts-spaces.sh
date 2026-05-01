#!/usr/bin/env bash
# reset-potts-spaces.sh
# Resets the potts-spaces demo repo to its initial state:
#   - GitHub issues: delete all existing issues and recreate fresh issues
#     with pipeline:todo (and keep non-pipeline labels)
#
# Notes:
#   - This script intentionally resets ISSUES only.
#   - It does NOT reset branches, remote history, task DB, or agents DB.
#
# Usage: bash scripts/reset-potts-spaces.sh [--dry-run]
#
# Requires: gh CLI (authenticated), git, sqlite3

set -euo pipefail

REPO="bsyonline/potts-spaces"
WORKSPACE="/Users/rolex/Dev/workspace/ai/potts-spaces"
SQLITE_DB="/Users/rolex/Dev/workspace/ai/potts/.potts/coordinator.sqlite"
AGENTS_DB="/Users/rolex/Dev/workspace/ai/potts/.potts/agents.sqlite"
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
echo "  Mode:      issues delete + recreate"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# ── 0. Confirm ──────────────────────────────────────────────
if ! $DRY_RUN; then
  read -r -p "This will delete and recreate all issues in $REPO. Continue? [y/N] " confirm
  if [[ "$(echo "$confirm" | tr '[:upper:]' '[:lower:]')" != "y" ]]; then
    echo "Aborted."
    exit 0
  fi
fi

# ── 1. Snapshot existing issues ──────────────────────────────
echo "1. Snapshotting existing issues..."

SNAPSHOT=$(gh issue list --repo "$REPO" --state all --json id,number,title,body,labels --limit 200)
SNAPSHOT_LINES=$(printf '%s' "$SNAPSHOT" | python3 -c '
import base64, json, sys
issues = json.load(sys.stdin)
issues.sort(key=lambda x: x["number"])
for i in issues:
    labels = [l["name"] for l in i.get("labels", []) if not l["name"].startswith("pipeline:")]
    title_b64 = base64.b64encode((i.get("title") or "").encode()).decode()
    body_b64 = base64.b64encode((i.get("body") or "").encode()).decode()
    labels_b64 = base64.b64encode(",".join(labels).encode()).decode()
    print("{}\t{}\t{}\t{}\t{}".format(i["id"], i["number"], title_b64, body_b64, labels_b64))
')

if [[ -z "$SNAPSHOT_LINES" ]]; then
  echo "  No issues found. Nothing to reset."
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  Complete"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  exit 0
fi

ISSUE_COUNT=$(printf '%s\n' "$SNAPSHOT_LINES" | wc -l | tr -d ' ')
echo "  Found $ISSUE_COUNT issues"

# ── 2. Delete existing issues ────────────────────────────────
echo "2. Deleting existing issues..."
while IFS=$'\t' read -r issue_id issue_num _title_b64 _body_b64 _labels_b64; do
  [[ -z "$issue_id" ]] && continue
  if $DRY_RUN; then
    echo "  [dry-run] delete issue #$issue_num ($issue_id)"
  else
    gh api graphql \
      -f query='mutation($id:ID!){deleteIssue(input:{issueId:$id}){clientMutationId}}' \
      -f id="$issue_id" >/dev/null
    echo "  ✓ Deleted issue #$issue_num"
  fi
done <<< "$SNAPSHOT_LINES"

# ── 3. Recreate fresh issues ─────────────────────────────────
echo "3. Recreating issues with pipeline:todo..."
while IFS=$'\t' read -r _issue_id old_num title_b64 body_b64 labels_b64; do
  [[ -z "$title_b64" ]] && continue

  title=$(printf '%s' "$title_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')
  body=$(printf '%s' "$body_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')
  labels_csv=$(printf '%s' "$labels_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')

  echo "  Recreating issue from old #$old_num: $title"
  if $DRY_RUN; then
    echo "  [dry-run] gh issue create --repo $REPO --title \"$title\" --body <body> --label pipeline:todo"
    [[ -n "$labels_csv" ]] && echo "  [dry-run] gh issue edit <new-number> --repo $REPO --add-label \"$labels_csv\""
  else
    new_url=$(gh issue create --repo "$REPO" --title "$title" --body "$body" --label "pipeline:todo")
    new_num="${new_url##*/}"
    if [[ -n "$labels_csv" ]]; then
      gh issue edit "$new_num" --repo "$REPO" --add-label "$labels_csv"
    fi
    echo "  ✓ Created issue #$new_num (from old #$old_num)"
  fi
done <<< "$SNAPSHOT_LINES"

# ── Done ──────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if $DRY_RUN; then
  echo "  DRY RUN complete — no changes were made"
else
  echo "  ✓ Issues delete + recreate complete!"
  echo ""
  echo "  Next steps:"
  echo "    1. Click 'Sync' in Issues view to refresh"
  echo "    2. Continue with your existing agents and local state"
fi
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
