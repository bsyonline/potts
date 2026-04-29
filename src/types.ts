type ReviewLevel = 1 | 2 | 3;

export type PipelineStage =
  | "todo"
  | "brainstorm"
  | "design"
  | "plan"
  | "dev"
  | `review_${ReviewLevel}`
  | `fix_${ReviewLevel}`
  | `self_fix_${ReviewLevel}`
  | "verify"
  | "blocked"
  | "done";

export type AgentRole =
  | "developer"
  | "reviewer"
  | "fixer"
  | "verifier"
  | "brainstormer"
  | "designer"
  | "planner";

export type AgentSignalType =
  | "BRAINSTORM_COMPLETE"
  | "DESIGN_COMPLETE"
  | "PLAN_COMPLETE"
  | "DEV_COMPLETE"
  | "REVIEW_COMPLETE"
  | "FIX_REVIEW_COMPLETE"
  | "VERIFY_COMPLETE"
  | "BLOCKED"
  | "FAILED";

export interface AgentSignal {
  type: AgentSignalType;
  outcome?: "approved" | "needs_changes" | "pass" | "fail";
  summary: string;
  detailsUrl?: string;
}

export interface IssueRef {
  number: number;
  title: string;
  labels: string[];
  createdAt: string;
  htmlUrl: string;
}
