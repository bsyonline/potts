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

export function fixingLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^fixing_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function selfFixingLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^self_fixing_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function roleForStage(stage: PipelineStage): AgentRole | null {
  if (stage === "in_dev") return "dev";
  if (stage === "verifying") return "verify";
  if (reviewLevel(stage) !== null) return "review";
  if (fixingLevel(stage) !== null) return "fix";
  if (selfFixingLevel(stage) !== null) return "review";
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

  const rl = reviewLevel(stage);
  if (rl !== null) {
    if (signal.outcome === "needs_changes") {
      return fixingLoopCount >= maxReviewFixLoops
        ? { nextStage: `self_fixing_${rl}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
        : { nextStage: `fixing_${rl}` as PipelineStage, nextRole: "fix", summaryStatus: "progress" };
    }
    if (signal.outcome !== "approved") {
      throw new Error(`review_${rl} received unexpected outcome: ${signal.outcome ?? "(none)"}`);
    }
    return rl < reviewLayers
      ? { nextStage: `review_${rl + 1}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  const fl = fixingLevel(stage);
  if (fl !== null) {
    return { nextStage: `review_${fl}` as PipelineStage, nextRole: "review", summaryStatus: "progress" };
  }

  const sfl = selfFixingLevel(stage);
  if (sfl !== null) {
    return sfl < reviewLayers
      ? { nextStage: `review_${sfl + 1}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  switch (stage) {
    case "in_dev":
      return { nextStage: "review_1", nextRole: "review", summaryStatus: "progress" };
    case "verifying":
      return signal.outcome === "pass"
        ? { nextStage: "done", nextRole: null, summaryStatus: "completed" }
        : { nextStage: "fixing_1", nextRole: "fix", summaryStatus: "progress" };
    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
