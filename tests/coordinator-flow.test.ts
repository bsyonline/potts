import { describe, expect, it } from "vitest";
import { transition } from "../src/pipeline/state-machine.js";

describe("coordinator flow", () => {
  it("happy path: dev → review approved → done", () => {
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 0, 0, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("fix loop: dev → review → fix → review → approved → done", () => {
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }, 0, 0, 3).nextStage;
    expect(stage).toBe("fix");
    stage = transition(stage, { type: "FIX_COMPLETE", summary: "fixed" }, 1, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 1, 0, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("fix loop exhausted, first dev retry: routes back to dev", () => {
    // 3 fix loops exhausted, no prior dev retries
    const stage = transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "still broken" }, 3, 0, 3).nextStage;
    expect(stage).toBe("dev");
  });

  it("fix loop exhausted, second time: routes to blocked", () => {
    // 3 fix loops exhausted, already retried dev once
    const stage = transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "still broken" }, 3, 1, 3).nextStage;
    expect(stage).toBe("blocked");
  });

  it("dev retry: dev → review → fix → ... → dev (retry) → review → approved → done", () => {
    // Simulate: first dev run completes, enters review-fix cycle, fix loop busts
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    // 3 fix loops done, no prior dev retries → back to dev
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "nope" }, 3, 0, 3).nextStage;
    expect(stage).toBe("dev");
    // dev retry completes → review again
    stage = transition(stage, { type: "DEV_COMPLETE", summary: "retried" }, 0, 1, 3).nextStage;
    expect(stage).toBe("review");
    // approved on retry
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok now" }, 0, 1, 3).nextStage;
    expect(stage).toBe("done");
  });
});
