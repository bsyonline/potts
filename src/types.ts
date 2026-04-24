type ReviewLevel = 1 | 2 | 3;

export type PipelineStage =
  | "todo"
  | "in_dev"
  | `review_${ReviewLevel}`
  | `fixing_${ReviewLevel}`
  | `self_fixing_${ReviewLevel}`
  | "verifying"
  | "blocked"
  | "done";

export type AgentRole = "dev" | "review" | "fix" | "verify";

export type AgentSignalType =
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
