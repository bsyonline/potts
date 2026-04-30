import { describe, expect, it } from "vitest";
import { roleForStage, transition } from "../src/pipeline/state-machine.js";

describe("roleForStage", () => {
  it("maps all stages to correct roles", () => {
    expect(roleForStage("brainstorm")).toBe("brainstormer");
    expect(roleForStage("design")).toBe("designer");
    expect(roleForStage("plan")).toBe("planner");
    expect(roleForStage("dev")).toBe("developer");
    expect(roleForStage("review")).toBe("reviewer");
    expect(roleForStage("fix")).toBe("fixer");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
    expect(roleForStage("todo")).toBeNull();
  });
});

describe("transition — pre-dev stages", () => {
  it("brainstorm → design → plan → dev", () => {
    expect(transition("brainstorm", { type: "BRAINSTORM_COMPLETE", summary: "done" }, 0, 0, 3).nextStage).toBe("design");
    expect(transition("design",     { type: "DESIGN_COMPLETE",     summary: "done" }, 0, 0, 3).nextStage).toBe("plan");
    expect(transition("plan",       { type: "PLAN_COMPLETE",       summary: "done" }, 0, 0, 3).nextStage).toBe("dev");
  });
});

describe("transition — dev → review", () => {
  it("dev always transitions to review", () => {
    expect(transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage).toBe("review");
    expect(transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 1, 3).nextStage).toBe("review");
  });
});

describe("transition — fix → review", () => {
  it("fix always returns to review", () => {
    expect(transition("fix", { type: "FIX_COMPLETE", summary: "fixed" }, 2, 0, 3).nextStage).toBe("review");
  });
});

describe("transition — review approved", () => {
  it("approved always goes to done regardless of loop counts", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 0, 0, 3).nextStage
    ).toBe("done");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 5, 1, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — review needs_changes, fix loop", () => {
  it("routes to fix when fixLoopCount < max", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 0, 0, 3).nextStage
    ).toBe("fix");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 2, 0, 3).nextStage
    ).toBe("fix");
  });

  it("routes to dev (retry) when fixLoopCount >= max and devRetryCount < 1", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 3, 0, 3).nextStage
    ).toBe("dev");
  });

  it("routes to blocked when fixLoopCount >= max and devRetryCount >= 1", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 3, 1, 3).nextStage
    ).toBe("blocked");
  });

  it("respects custom maxReviewFixLoops", () => {
    // maxReviewFixLoops = 1: only 1 fix allowed, then dev retry
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 0, 0, 1).nextStage
    ).toBe("fix");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 0, 1).nextStage
    ).toBe("dev");
  });
});

describe("transition — BLOCKED and FAILED", () => {
  it("always routes to blocked regardless of stage", () => {
    expect(transition("dev",    { type: "BLOCKED", summary: "missing" }, 0, 0, 3).nextStage).toBe("blocked");
    expect(transition("review", { type: "FAILED",  summary: "crash"   }, 0, 0, 3).nextStage).toBe("blocked");
    expect(transition("fix",    { type: "BLOCKED", summary: "stuck"   }, 2, 1, 3).nextStage).toBe("blocked");
  });
});

describe("transition — summaryStatus", () => {
  it("returns completed only for done transitions", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 0, 0, 3).summaryStatus
    ).toBe("completed");
  });

  it("returns blocked for blocked transitions", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 3, 1, 3).summaryStatus
    ).toBe("blocked");
    expect(
      transition("dev", { type: "BLOCKED", summary: "stuck" }, 0, 0, 3).summaryStatus
    ).toBe("blocked");
  });

  it("returns progress for all other transitions", () => {
    expect(
      transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).summaryStatus
    ).toBe("progress");
  });
});
