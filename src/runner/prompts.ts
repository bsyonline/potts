import type { AgentRole, IssueRef, PipelineStage } from "../types.js";
import { selfFixLevel } from "../pipeline/state-machine.js";

export function buildPrompt(
  role: AgentRole,
  stage: PipelineStage,
  issue: IssueRef,
  extraContext?: string
): string {
  const common = [
    "You are a non-interactive pipeline worker running under a local coordinator.",
    `Work on GitHub issue #${issue.number}: ${issue.title}.`,
    `Current pipeline stage: ${stage}.`,
    `Issue URL: ${issue.htmlUrl}.`,
    "Do not modify pipeline labels directly.",
    "Do not ask clarifying questions.",
    "Do not keep exploring once you know you are blocked.",
    "If you cannot safely continue because context is missing or the repo is not ready, emit a BLOCKED signal instead of asking a question.",
    "Your final response must contain exactly one structured signal block and no extra prose after it.",
    extraContext ?? null
  ].filter(Boolean);

  if (role === "brainstormer") {
    return [
      ...common,
      "Produce a brainstorm document covering problem space, possible approaches, and open questions.",
      "Write your output to docs/brainstorm.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"BRAINSTORM_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "designer") {
    return [
      ...common,
      "Produce a design document defining architecture, key interfaces, and data flow.",
      "Write your output to docs/design.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"DESIGN_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "planner") {
    return [
      ...common,
      "Produce a step-by-step implementation plan with file-level tasks.",
      "Write your output to docs/plan.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"PLAN_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "developer") {
    return [
      ...common,
      "First inspect the repository with the minimum commands needed to decide whether implementation can start.",
      "An empty or greenfield repository is not, by itself, a blocker.",
      "If this appears to be the first issue in a new repository, bootstrap the minimum project structure needed to implement the issue and continue.",
      "Only emit BLOCKED when key requirements are missing or the issue depends on existing project context that is absent.",
      "When continuing, follow the spirit of superpowers:brainstorming, superpowers:writing-plans, superpowers:systematic-debugging, and superpowers:verification-before-completion without spending extra turns reading skill files unless strictly needed.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"DEV_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (selfFixLevel(stage) !== null) {
    return [
      ...common,
      "The fix agent was unable to resolve the issues you identified during code review after multiple attempts.",
      "You are now directly applying your own review feedback to the code.",
      "Make the minimum changes needed to address the issues you identified. Do not re-review — just fix.",
      "After making the fix, commit the changes.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "reviewer") {
    return [
      ...common,
      "Perform a concise code review and decide whether the implementation is approved or needs changes.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}\n```'
    ].join("\n");
  }

  if (role === "fixer") {
    return [
      ...common,
      "Apply the received review feedback and make the minimum necessary changes.",
      "Prefer using the provided review summary instead of re-querying remote metadata.",
      "If the root cause is unclear, use a brief systematic debugging approach.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\n```'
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
    'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
    'Otherwise use: ```signal\n{"type":"VERIFY_COMPLETE","outcome":"pass|fail","summary":"..."}\n```'
  ].join("\n");
}
