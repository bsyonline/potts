#!/usr/bin/env bash
# reset-potts-spaces.sh
# Resets the potts-spaces demo repo to its initial state:
#   - main branch: hard reset to TARGET_RESET_COMMIT and force-push to remote
#   - Branch cleanup: delete all non-main branches locally and remotely
#   - GitHub issues: delete all existing issues and recreate fresh issues
#     with pipeline:todo (and keep non-pipeline labels)
#
# Notes:
#   - This script rewrites remote main history (force push).
#   - It resets issue stage session mappings in agents DB.
#   - It does NOT reset task DB.
#   - After reset, it strips the pre-implemented /hello feature so issue flows
#     do not auto-complete due to already-satisfied baseline code.
#
# Usage: bash scripts/reset-potts-spaces.sh [--dry-run]
#
# Requires: gh CLI (authenticated), git, sqlite3

set -euo pipefail

REPO="bsyonline/potts-spaces"
WORKSPACE="/Users/rolex/Dev/workspace/ai/potts-spaces"
SQLITE_DB="/Users/rolex/Dev/workspace/ai/potts/.potts/coordinator.sqlite"
AGENTS_DB="/Users/rolex/Dev/workspace/ai/potts/.potts/agents.sqlite"
INIT_COMMIT=""
TARGET_RESET_COMMIT="ec16310dbb65ea483bc994dcfb41ac5176ccfc0d"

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

ensure_required_labels() {
  echo "0.7 Ensuring required labels exist..."

  ensure_label() {
    local name="$1"
    local color="$2"
    local description="$3"
    if $DRY_RUN; then
      echo "  [dry-run] gh label create \"$name\" --repo $REPO --color $color --description \"$description\" --force"
    else
      gh label create "$name" --repo "$REPO" --color "$color" --description "$description" --force >/dev/null
      echo "  ✓ label: $name"
    fi
  }

  ensure_label "pipeline:todo" "ededed" "Pipeline stage: todo"
  ensure_label "enhancement" "a2eeef" "New feature or request"
  ensure_label "documentation" "0075ca" "Documentation improvements"
  ensure_label "priority:high" "e11d48" "High priority work item"
  ensure_label "priority:medium" "fbca04" "Medium priority work item"
  ensure_label "priority:low" "0e8a16" "Low priority work item"
}

reset_issue_stage_sessions() {
  echo "0.8 Clearing persisted issue stage sessions..."

  if [[ ! -f "$AGENTS_DB" ]]; then
    echo "  ↷ Agents DB not found, skipping: $AGENTS_DB"
    return
  fi

  if $DRY_RUN; then
    echo "  [dry-run] sqlite3 $AGENTS_DB \"DELETE FROM issue_stage_session;\""
  else
    sqlite3 "$AGENTS_DB" "DELETE FROM issue_stage_session;"
  fi

  echo "  ✓ Cleared issue_stage_session"
}

create_seed_issues() {
  echo "3.1 Creating default seed issues with pipeline:todo..."
  local created_count=0

  create_seed_issue() {
    local title="$1"
    local labels_csv="$2"
    local body="$3"

    if $DRY_RUN; then
      echo "  [dry-run] gh issue create --repo $REPO --title \"$title\" --body <body> --label pipeline:todo"
      [[ -n "$labels_csv" ]] && echo "  [dry-run] gh issue edit <new-number> --repo $REPO --add-label \"$labels_csv\""
    else
      new_url=$(gh issue create --repo "$REPO" --title "$title" --body "$body" --label "pipeline:todo")
      new_num="${new_url##*/}"
      if [[ -n "$labels_csv" ]]; then
        gh issue edit "$new_num" --repo "$REPO" --add-label "$labels_csv"
      fi
      echo "  ✓ Created seed issue #$new_num: $title"
    fi

    created_count=$((created_count + 1))
  }

  create_seed_issue \
    "Add health check route" \
    "enhancement,priority:high" \
    $'## Goal\nAdd a /health endpoint for simple uptime checks.\n\n## Acceptance Criteria\n- endpoint exists\n- returns HTTP 200\n- includes one basic automated test'

  create_seed_issue \
    "Document local development startup" \
    "documentation,priority:low" \
    $'## Goal\nDocument how to run the app locally.\n\n## Acceptance Criteria\n- README contains startup steps\n- includes test command\n- includes expected response examples'

  create_seed_issue \
    "Add request logging for incoming paths" \
    "enhancement,priority:high" \
    $'## Goal\nLog each incoming request path to stdout for easier debugging.\n\n## Acceptance Criteria\n- logs include request path\n- existing behavior remains unchanged\n- includes one basic automated test'

  echo "  ✓ Seeded $created_count default issues"
}

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Potts-spaces reset script"
echo "  Repo:      $REPO"
echo "  Workspace: $WORKSPACE"
echo "  Mode:      reset+force-push main + delete non-main branches + issues delete+recreate"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

if [[ ! -d "$WORKSPACE/.git" ]]; then
  echo "✗ Workspace is not a git repository: $WORKSPACE"
  exit 1
fi

INIT_COMMIT=$(git -C "$WORKSPACE" rev-parse --verify "$TARGET_RESET_COMMIT" 2>/dev/null || true)
if [[ -z "$INIT_COMMIT" ]]; then
  echo "✗ Could not resolve target commit $TARGET_RESET_COMMIT in $WORKSPACE"
  exit 1
fi

echo "Reset target commit: $INIT_COMMIT"
echo ""

# ── 0. Confirm ──────────────────────────────────────────────
if ! $DRY_RUN; then
  read -r -p "This will hard reset main, force-push remote main, delete all non-main branches (local+remote), and delete/recreate all issues in $REPO. Continue? [y/N] " confirm
  if [[ "$(echo "$confirm" | tr '[:upper:]' '[:lower:]')" != "y" ]]; then
    echo "Aborted."
    exit 0
  fi
fi

# ── 0.5 Reset main + force push + prune branches ───────────
echo "0.5 Resetting main, force-pushing remote, and removing non-main branches..."

if $DRY_RUN; then
  echo "  [dry-run] git -C $WORKSPACE fetch --all --prune"
  echo "  [dry-run] git -C $WORKSPACE checkout main"
  echo "  [dry-run] git -C $WORKSPACE reset --hard $INIT_COMMIT"
  echo "  [dry-run] git -C $WORKSPACE push origin main --force"
  echo "  [dry-run] git -C $WORKSPACE clean -fdx"
  echo "  [dry-run] delete all local branches except main"
  echo "  [dry-run] delete all remote branches except main"
else
  git -C "$WORKSPACE" fetch --all --prune
  git -C "$WORKSPACE" checkout main
  git -C "$WORKSPACE" reset --hard "$INIT_COMMIT"
  git -C "$WORKSPACE" push origin main --force
  git -C "$WORKSPACE" clean -fdx

  # Remove all local branches except main.
  LOCAL_BRANCHES=$(git -C "$WORKSPACE" for-each-ref refs/heads --format='%(refname:short)' | grep -v '^main$' || true)
  if [[ -n "$LOCAL_BRANCHES" ]]; then
    while IFS= read -r branch; do
      [[ -z "$branch" ]] && continue
      git -C "$WORKSPACE" branch -D "$branch" >/dev/null
    done <<< "$LOCAL_BRANCHES"
  fi

  # Remove all remote branches except main.
  REMOTE_BRANCHES=$(git -C "$WORKSPACE" ls-remote --heads origin | awk '{print $2}' | sed 's#refs/heads/##' | grep -v '^main$' || true)
  if [[ -n "$REMOTE_BRANCHES" ]]; then
    while IFS= read -r branch; do
      [[ -z "$branch" ]] && continue
      git -C "$WORKSPACE" push origin --delete "$branch" >/dev/null
    done <<< "$REMOTE_BRANCHES"
  fi

  git -C "$WORKSPACE" fetch --prune origin
fi
echo "  ✓ main reset to $INIT_COMMIT, remote main force-pushed, non-main branches cleaned"

# ── 0.6 Strip pre-satisfied hello baseline ──────────────────
echo "0.6 Removing pre-satisfied hello baseline from local workspace..."
APP_FILE="$WORKSPACE/potts_spaces/app.py"
HELLO_TEST_FILE="$WORKSPACE/tests/test_hello_smoke.py"

if $DRY_RUN; then
  echo "  [dry-run] remove $APP_FILE if present"
  echo "  [dry-run] rm -f $HELLO_TEST_FILE"
else
  rm -f "$APP_FILE"
  rm -f "$HELLO_TEST_FILE"
fi
echo "  ✓ Baseline no longer contains /hello implementation or hello smoke tests"

reset_issue_stage_sessions

ensure_required_labels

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
  echo "  No existing issues found. Seeding default issues instead."
  create_seed_issues
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  if $DRY_RUN; then
    echo "  DRY RUN complete — no changes were made"
  else
    echo "  ✓ Seed issue creation complete!"
  fi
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
RECREATED_COUNT=0
while IFS=$'\t' read -r _issue_id old_num title_b64 body_b64 labels_b64; do
  [[ -z "$title_b64" ]] && continue

  title=$(printf '%s' "$title_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')
  body=$(printf '%s' "$body_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')
  labels_csv=$(printf '%s' "$labels_b64" | python3 -c 'import base64,sys; print(base64.b64decode(sys.stdin.read()).decode())')

  # origin/main already contains this feature; recreating this issue causes
  # deterministic no-op DEV_COMPLETE and immediate merge.
  title_lc=$(printf '%s' "$title" | tr '[:upper:]' '[:lower:]')
  if [[ "$title_lc" == *"add hello endpoint mvp smoke test"* ]]; then
    echo "  ↷ Skipping old #$old_num: $title (already satisfied on main)"
    continue
  fi

  # Override priorities for specific issues regardless of snapshot labels.
  title_lc=$(printf '%s' "$title" | tr '[:upper:]' '[:lower:]')
  if [[ "$title_lc" == *"add health check route"* ]] || [[ "$title_lc" == *"add request logging for incoming paths"* ]]; then
    labels_csv=$(printf '%s' "$labels_csv" | sed 's/priority:[a-z]*/priority:high/g')
    if [[ "$labels_csv" != *"priority:high"* ]]; then
      labels_csv="${labels_csv:+$labels_csv,}priority:high"
    fi
  fi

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
  RECREATED_COUNT=$((RECREATED_COUNT + 1))
done <<< "$SNAPSHOT_LINES"

if [[ "$RECREATED_COUNT" -eq 0 ]]; then
  echo "  No issues were recreated (all filtered). Seeding defaults."
  create_seed_issues
fi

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
