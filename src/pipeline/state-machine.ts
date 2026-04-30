import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

export interface StageAction {
  nextStage: PipelineStage;
  nextRole: AgentRole | null;
  summaryStatus: "progress" | "blocked" | "completed";
}

const MAX_DEV_RETRIES = 1;

export function roleForStage(stage: PipelineStage): AgentRole | null {
  switch (stage) {
    case "brainstorm": return "brainstormer";
    case "design":     return "designer";
    case "plan":       return "planner";
    case "dev":        return "developer";
    case "review":     return "reviewer";
    case "fix":        return "fixer";
    default:           return null;
  }
}

export function transition(
  stage: PipelineStage,
  signal: AgentSignal,
  fixLoopCount: number,
  devRetryCount: number,
  maxReviewFixLoops: number
): StageAction {
  if (signal.type === "BLOCKED" || signal.type === "FAILED") {
    return { nextStage: "blocked", nextRole: null, summaryStatus: "blocked" };
  }

  switch (stage) {
    case "brainstorm": return { nextStage: "design",  nextRole: "designer",   summaryStatus: "progress" };
    case "design":     return { nextStage: "plan",    nextRole: "planner",    summaryStatus: "progress" };
    case "plan":       return { nextStage: "dev",     nextRole: "developer",  summaryStatus: "progress" };
    case "dev":        return { nextStage: "review",  nextRole: "reviewer",   summaryStatus: "progress" };
    case "fix":        return { nextStage: "review",  nextRole: "reviewer",   summaryStatus: "progress" };

    case "review": {
      if (signal.outcome === "approved") {
        return { nextStage: "done", nextRole: null, summaryStatus: "completed" };
      }
      if (signal.outcome === "needs_changes") {
        if (fixLoopCount < maxReviewFixLoops) {
          return { nextStage: "fix",     nextRole: "fixer",     summaryStatus: "progress" };
        }
        if (devRetryCount < MAX_DEV_RETRIES) {
          return { nextStage: "dev",     nextRole: "developer", summaryStatus: "progress" };
        }
        return { nextStage: "blocked", nextRole: null,         summaryStatus: "blocked" };
      }
      throw new Error(`review received unexpected outcome: ${signal.outcome ?? "(none)"}`);
    }

    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
