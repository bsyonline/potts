import { describe, expect, it } from "vitest";
import { transition } from "../src/pipeline/state-machine.js";

describe("coordinator flow", () => {
  it("single layer: dev → review loop → done", () => {
    let stage = transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }, 1, 0, 3).nextStage;
    expect(stage).toBe("review_1");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }, 1, 0, 3).nextStage;
    expect(stage).toBe("fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 1, 1, 3).nextStage;
    expect(stage).toBe("review_1");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 1, 1, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("single layer: reviewer self-fixes after max loops then done", () => {
    // 3 fix loops exhausted
    let stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 3, 3).nextStage;
    expect(stage).toBe("self_fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 1, 3, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("two layers: review_1 passes to review_2, self_fixing_1 escalates to review_2", () => {
    // Normal path: review_1 approves → review_2
    let stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage;
    expect(stage).toBe("review_2");

    // Self-fix path: review_1 loops exhaust → self_fixing_1 → review_2
    stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 2, 3, 3).nextStage;
    expect(stage).toBe("self_fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 3, 3).nextStage;
    expect(stage).toBe("review_2");
  });
});
