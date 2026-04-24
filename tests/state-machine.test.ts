import { describe, expect, it } from "vitest";
import { roleForStage, transition } from "../src/pipeline/state-machine.js";

describe("pipeline state machine", () => {
  it("accepts self_fixing stages as valid PipelineStage", () => {
    // TypeScript compile-check: these must be assignable to PipelineStage
    const stages: import("../src/types.js").PipelineStage[] = [
      "self_fixing_1", "self_fixing_2", "self_fixing_3"
    ];
    expect(stages).toHaveLength(3);
  });

  it("maps stages to roles", () => {
    expect(roleForStage("in_dev")).toBe("dev");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
  });

  it("moves dev to review", () => {
    expect(transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }).nextStage).toBe("in_review");
  });

  it("routes review feedback correctly", () => {
    expect(
      transition("in_review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }).nextStage
    ).toBe("fixing_review");
    expect(
      transition("in_review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }).nextStage
    ).toBe("done");
  });

  it("moves blocked signals into the blocked terminal stage", () => {
    expect(transition("in_dev", { type: "BLOCKED", summary: "missing requirements" }).nextStage).toBe("blocked");
    expect(transition("verifying", { type: "FAILED", summary: "verify failed to run" }).nextStage).toBe("blocked");
  });
});
