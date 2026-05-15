import type { AgentRole, IssueRef, PipelineStage } from "../types.js";
import type { SignalOutputProtocol } from "./agent-runner.js";

function signalProtocolLines(blockedJson: string, successJson: string): string[] {
  return [
    "Signal output protocol (required):",
    "- Output exactly one envelope and nothing else after it:",
    "  POTTS_SIGNAL_BEGIN",
    "  <single-line JSON object>",
    "  POTTS_SIGNAL_END",
    "Blocked example:",
    "POTTS_SIGNAL_BEGIN",
    blockedJson,
    "POTTS_SIGNAL_END",
    "Success example:",
    "POTTS_SIGNAL_BEGIN",
    successJson,
    "POTTS_SIGNAL_END",
  ];
}

function jsonSignalProtocolLines(blockedJson: string, successJson: string): string[] {
  return [
    "Signal output protocol (required):",
    "- Output exactly one single-line JSON object and nothing else.",
    "- Do not wrap in markdown fences.",
    "Blocked example:",
    blockedJson,
    "Success example:",
    successJson,
  ];
}

export function buildPrompt(
  role: AgentRole,
  stage: PipelineStage,
  issue: IssueRef,
  extraContext?: string,
  outputProtocol: SignalOutputProtocol = "envelope"
): string {
  const protocolLines = outputProtocol === "json-object" ? jsonSignalProtocolLines : signalProtocolLines;
  const common = [
    "You are a non-interactive pipeline worker running under a local coordinator.",
    `Work on GitHub issue #${issue.number}: ${issue.title}.`,
    `Current pipeline stage: ${stage}.`,
    `Issue URL: ${issue.htmlUrl}.`,
    "Do not modify pipeline labels directly.",
    "Do not ask clarifying questions.",
    "Do not keep exploring once you know you are blocked.",
    "If you cannot safely continue because context is missing or the repo is not ready, emit a BLOCKED signal instead of asking a question.",
    outputProtocol === "json-object"
      ? "Your final response must be exactly one JSON object (no fences, no extra text)."
      : "Your final response must follow the POTTS signal envelope protocol.",
    extraContext ?? null
  ].filter(Boolean);

  if (role === "brainstormer") {
    return [
      ...common,
      "Produce a brainstorm document covering problem space, possible approaches, and open questions.",
      "Write your output to docs/brainstorm.md and commit the file.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"missing repository context for brainstorming"}',
        '{"type":"BRAINSTORM_COMPLETE","summary":"brainstorm doc added with candidate approaches and tradeoffs"}'
      )
    ].join("\n");
  }

  if (role === "designer") {
    return [
      ...common,
      "Produce a design document defining architecture, key interfaces, and data flow.",
      "Write your output to docs/design.md and commit the file.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"missing architecture constraints required for safe design"}',
        '{"type":"DESIGN_COMPLETE","summary":"design doc added with architecture, interfaces, and data flow"}'
      )
    ].join("\n");
  }

  if (role === "planner") {
    return [
      ...common,
      "Produce a step-by-step implementation plan with file-level tasks.",
      "Write your output to docs/plan.md and commit the file.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"missing acceptance criteria required for implementation plan"}',
        '{"type":"PLAN_COMPLETE","summary":"implementation plan added with ordered file-level tasks"}'
      )
    ].join("\n");
  }

  if (role === "developer") {
    return [
      ...common,
      "Development policy: strict TDD (red -> green -> refactor) for every behavior change.",
      "TDD hard requirements:",
      "- Write or update a failing test first, then verify it fails for the expected reason.",
      "- Implement the minimum production change to make that test pass.",
      "- Re-run the targeted tests and then relevant broader tests before completing.",
      "- If the issue is a bugfix, include a regression test that fails before the fix.",
      "Execution scope:",
      "- Inspect the repository with the minimum commands required for a safe start.",
      "- Empty or greenfield repositories are not blockers; bootstrap the smallest viable structure and continue.",
      "- Do not gold-plate or refactor unrelated areas.",
      "- Documentation-only tasks are valid dev work; complete them directly with concise, accurate docs updates.",
      "Blocking policy:",
      "- Emit BLOCKED only when required context or external access is missing and no safe local fallback exists.",
      "- Do not mark BLOCKED for solvable implementation choices.",
      "- Do not emit BLOCKED only because a task is documentation-only or because strict TDD is not applicable.",
      "Completion criteria:",
      "- Ensure implementation matches issue intent and tests cover the changed behavior.",
      "- For documentation-only tasks, validate by checking referenced commands/paths for correctness and consistency.",
      "- Keep summary concise and factual (what changed + what validated).",
      "- DEV_COMPLETE summary must include `verified_by: <command> (exit <n>)` from this run.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"missing required access to repository workspace"}',
        '{"type":"DEV_COMPLETE","summary":"added request logging with tests; verified_by: npm test (exit 0)","detailsUrl":"https://example.test/issue/123"}'
      )
    ].join("\n");
  }

  if (role === "reviewer") {
    return [
      ...common,
      "Perform a rigorous code review equivalent to requesting-code-review-pipeline quality.",
      "Review scope and bar:",
      "- Focus on the PR/branch changes for this issue and their direct impact.",
      "- Evaluate correctness, regressions, tests, and safety/maintainability.",
      "- Mark approved only when there are no blocking issues.",
      "- Mark needs_changes when one or more blocking issues exist.",
      "- If outcome is needs_changes, summary must include numbered blocker clauses: `blocker_1: ...; blocker_2: ...`.",
      "Process constraints:",
      "- Non-interactive mode: do not ask clarifying questions.",
      "- If required context is missing and safe review cannot continue, emit BLOCKED.",
      "- Keep summary concise, concrete, and actionable.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"cannot access pull request diff for review"}',
        '{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"approved: no blocking findings OR blocker_1: missing regression test; blocker_2: unsafe null handling","detailsUrl":"https://example.test/review/123"}'
      )
    ].join("\n");
  }

  if (role === "fixer") {
    return [
      ...common,
      "Fix policy: apply review feedback with the minimum necessary changes, preserving intended behavior.",
      "This fix stage is context-bound to the original developer for this issue. Continue from the same implementation context.",
      "Execution rules:",
      "- Prioritize reviewer-blocking findings first.",
      "- Add or update tests for each fixed behavior before or alongside code changes.",
      "- Use latest provided review summaries as the source of truth; avoid unnecessary metadata re-fetching.",
      "- If root cause is unclear, do brief systematic debugging before patching.",
      "Completion criteria:",
      "- Address review blockers directly.",
      "- Keep summary concise and include what was fixed + what was verified.",
      "- FIX_COMPLETE summary must include `root_cause:`, `fix:`, and `verified_by: <command> (exit <n>)` clauses.",
      ...protocolLines(
        '{"type":"BLOCKED","summary":"review findings reference missing files not present in workspace"}',
        '{"type":"FIX_COMPLETE","summary":"root_cause: missing null guard; fix: added guard and regression test; verified_by: npm test (exit 0)","detailsUrl":"https://example.test/fix/123"}'
      )
    ].join("\n");
  }

  return [
    ...common,
    "Verification policy:",
    "- PASS only when tests/verification commands pass and acceptance criteria are covered by evidence.",
    "- FAIL when tests fail or acceptance criteria are not met.",
    "- BLOCKED only for external constraints you cannot control (permissions/network/tooling), and only after attempting an equivalent local fallback.",
    "If local HTTP socket binding is denied, fallback to in-process app-boundary verification instead of returning BLOCKED.",
    "Do not treat socket bind restrictions as BLOCKED when a valid in-process verification path exists.",
    "VERIFY_COMPLETE summary must include `verification_command:`, `exit_code:`, and `evidence:` clauses.",
    ...protocolLines(
      '{"type":"BLOCKED","summary":"required verification tool is unavailable in current environment"}',
      '{"type":"VERIFY_COMPLETE","outcome":"pass|fail","summary":"verification_command: npm test; exit_code: 0; evidence: 12 passed"}'
    )
  ].join("\n");
}
