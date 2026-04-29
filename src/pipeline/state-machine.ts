import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

export interface StageAction {
  nextStage: PipelineStage;
  nextRole: AgentRole | null;
  summaryStatus: "progress" | "blocked" | "completed";
}

export function reviewLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^review_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function fixLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^fix_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function selfFixLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^self_fix_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function roleForStage(stage: PipelineStage): AgentRole | null {
  if (stage === "brainstorm") return "brainstormer";
  if (stage === "design") return "designer";
  if (stage === "plan") return "planner";
  if (stage === "dev") return "developer";
  if (stage === "verify") return "verifier";
  if (reviewLevel(stage) !== null) return "reviewer";
  if (fixLevel(stage) !== null) return "fixer";
  if (selfFixLevel(stage) !== null) return "reviewer";
  return null;
}

export function transition(
  stage: PipelineStage,
  signal: AgentSignal,
  reviewLayers: number,
  fixingLoopCount = 0,
  maxReviewFixLoops = 3
): StageAction {
  if (signal.type === "BLOCKED" || signal.type === "FAILED") {
    return { nextStage: "blocked", nextRole: null, summaryStatus: "blocked" };
  }

  if (stage === "brainstorm") return { nextStage: "design",  nextRole: "designer",     summaryStatus: "progress" };
  if (stage === "design")     return { nextStage: "plan",    nextRole: "planner",      summaryStatus: "progress" };
  if (stage === "plan")       return { nextStage: "dev",     nextRole: "developer",    summaryStatus: "progress" };

  const rl = reviewLevel(stage);
  if (rl !== null) {
    if (signal.outcome === "needs_changes") {
      return fixingLoopCount >= maxReviewFixLoops
        ? { nextStage: `self_fix_${rl}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
        : { nextStage: `fix_${rl}` as PipelineStage,      nextRole: "fixer",    summaryStatus: "progress" };
    }
    if (signal.outcome !== "approved") {
      throw new Error(`review_${rl} received unexpected outcome: ${signal.outcome ?? "(none)"}`);
    }
    return rl < reviewLayers
      ? { nextStage: `review_${rl + 1}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  const fl = fixLevel(stage);
  if (fl !== null) {
    return { nextStage: `review_${fl}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" };
  }

  const sfl = selfFixLevel(stage);
  if (sfl !== null) {
    return sfl < reviewLayers
      ? { nextStage: `review_${sfl + 1}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  switch (stage) {
    case "dev":
      return { nextStage: "review_1", nextRole: "reviewer", summaryStatus: "progress" };
    case "verify":
      return signal.outcome === "pass"
        ? { nextStage: "done",  nextRole: null,     summaryStatus: "completed" }
        : { nextStage: "fix_1", nextRole: "fixer",  summaryStatus: "progress" };
    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
