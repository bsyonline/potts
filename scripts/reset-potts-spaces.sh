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
  ensure_label "test:smoke" "bfd4f2" "Smoke pipeline test case"
  ensure_label "test:stress" "f9d0c4" "Stress pipeline test case"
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
  echo "3.1 Creating default seed issues (smoke + stress) with pipeline:todo..."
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
    "enhancement,priority:high,test:smoke" \
    $'## Goal\nAdd a /health endpoint for simple uptime checks.\n\n## Acceptance Criteria\n- endpoint exists\n- returns HTTP 200\n- includes one basic automated test'

  create_seed_issue \
    "Document local development startup" \
    "documentation,priority:low,test:smoke" \
    $'## Goal\nDocument how to run the app locally.\n\n## Acceptance Criteria\n- README contains startup steps\n- includes test command\n- includes expected response examples'

  create_seed_issue \
    "Add request logging for incoming paths" \
    "enhancement,priority:high,test:smoke" \
    $'## Goal\nLog each incoming request path to stdout for easier debugging.\n\n## Acceptance Criteria\n- logs include request path\n- existing behavior remains unchanged\n- includes one basic automated test'

  create_seed_issue \
    "Health check: ready/live split with metadata contract" \
    "enhancement,priority:high,test:stress" \
    $'## Goal\nExtend health endpoints with strict contract and readiness split.\n\n## Requirements\n- Add `/live` and `/ready` endpoints.\n- `/live` returns process liveness only.\n- `/ready` validates service dependencies (use current repo capabilities; no fake external calls).\n- Response JSON must include: `status`, `uptime_seconds`, `version`, `build`.\n\n## Acceptance Criteria\n- Contract tests cover required fields and types.\n- Time-dependent assertions are stable (no flaky tests).\n- Existing `/health` callers remain compatible or migration path is documented.\n\n## Review Focus\n- Backward compatibility\n- Edge cases around dependency failure mode\n- Deterministic test behavior'

  create_seed_issue \
    "Request tracing: x-request-id propagation and log correlation" \
    "enhancement,priority:high,test:stress" \
    $'## Goal\nImplement end-to-end request correlation with request IDs.\n\n## Requirements\n- Accept upstream `X-Request-ID` if valid; otherwise generate one.\n- Include request id in response header and structured logs.\n- Ensure all request logs in one flow carry the same id.\n\n## Acceptance Criteria\n- Concurrency test ensures request ids do not leak across requests.\n- Case-insensitive header handling is covered.\n- Existing behavior remains unchanged aside from added header/log fields.\n\n## Review Focus\n- Concurrency safety\n- Header normalization\n- Log/response consistency'

  create_seed_issue \
    "Unified error envelope with safe redaction" \
    "enhancement,priority:medium,test:stress" \
    $'## Goal\nNormalize API error responses without leaking internals.\n\n## Requirements\n- Standardize error payload: `code`, `message`, `request_id`.\n- Map common failure classes to stable status codes.\n- Keep detailed stack traces in server logs only.\n\n## Acceptance Criteria\n- Regression tests verify no internal paths/stack traces appear in client payloads.\n- Negative-path tests cover at least 3 distinct error classes.\n- Error format is consistent across endpoints.\n\n## Review Focus\n- Security redaction\n- Status-code correctness\n- Backward compatibility risk'

  create_seed_issue \
    "Config reload with validation and safe rollback" \
    "enhancement,priority:medium,test:stress" \
    $'## Goal\nSupport runtime config reload with strict validation.\n\n## Requirements\n- Add reload mechanism for runtime config.\n- Validate new config atomically; reject invalid configs without partial apply.\n- Preserve last known-good config on validation failure.\n\n## Acceptance Criteria\n- Tests cover valid reload, invalid reload, and concurrent read during reload.\n- Validation errors are actionable and stable.\n- No service interruption during failed reload.\n\n## Review Focus\n- Atomicity and race conditions\n- Rollback guarantees\n- Operator observability'

  create_seed_issue \
    "Idempotent create endpoint under concurrent retries" \
    "enhancement,priority:high,test:stress" \
    $'## Goal\nMake create operation idempotent for retry-safe clients.\n\n## Requirements\n- Support idempotency key for create requests.\n- Same key + same payload returns same resource result.\n- Detect same key + different payload and return deterministic conflict behavior.\n\n## Acceptance Criteria\n- Concurrency tests prove no duplicate records under parallel retries.\n- Conflict behavior is documented and tested.\n- Non-idempotent paths are unchanged.\n\n## Review Focus\n- Race condition handling\n- Data consistency\n- Conflict semantics'

  create_seed_issue \
    "List API: filter + sort + pagination stability contract" \
    "enhancement,priority:medium,test:stress" \
    $'## Goal\nHarden list endpoint behavior under combined query options.\n\n## Requirements\n- Support multi-condition filter + sort + pagination together.\n- Return stable `total` and deterministic ordering.\n- Handle invalid query parameters with clear errors.\n\n## Acceptance Criteria\n- Tests cover boundary pages, empty results, invalid params, and tie-break ordering.\n- `total` reflects filtered dataset, not raw dataset.\n- No off-by-one errors in paging.\n\n## Review Focus\n- Deterministic ordering\n- Correct total semantics\n- Boundary-condition correctness'

  echo "  ✓ Seeded $created_count default issues (smoke + stress)"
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

# ── 1. Delete existing issues ────────────────────────────────
echo "1. Deleting existing issues..."
EXISTING=$(gh issue list --repo "$REPO" --state all --json id,number --limit 200)
EXISTING_LINES=$(printf '%s' "$EXISTING" | python3 -c '
import json, sys
for i in json.load(sys.stdin):
    print("{}\t{}".format(i.get("id", ""), i.get("number", "")))
')

if [[ -n "$EXISTING_LINES" ]]; then
  while IFS=$'\t' read -r issue_id issue_num; do
    [[ -z "$issue_id" ]] && continue
    if $DRY_RUN; then
      echo "  [dry-run] delete issue #$issue_num ($issue_id)"
    else
      gh api graphql \
        -f query='mutation($id:ID!){deleteIssue(input:{issueId:$id}){clientMutationId}}' \
        -f id="$issue_id" >/dev/null
      echo "  ✓ Deleted issue #$issue_num"
    fi
  done <<< "$EXISTING_LINES"
else
  echo "  No existing issues found."
fi

# ── 2. Create canonical seed set ─────────────────────────────
echo "2. Creating canonical seed issue set..."
create_seed_issues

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
