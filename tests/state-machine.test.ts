import { describe, expect, it } from "vitest";
import { fixLevel, reviewLevel, roleForStage, selfFixLevel, transition } from "../src/pipeline/state-machine.js";

describe("stage level helpers", () => {
  it("reviewLevel extracts level number from review stages", () => {
    expect(reviewLevel("review_1")).toBe(1);
    expect(reviewLevel("review_2")).toBe(2);
    expect(reviewLevel("review_3")).toBe(3);
    expect(reviewLevel("fix_1")).toBeNull();
    expect(reviewLevel("dev")).toBeNull();
  });

  it("fixLevel extracts level from fix_N stages", () => {
    expect(fixLevel("fix_1")).toBe(1);
    expect(fixLevel("fix_3")).toBe(3);
    expect(fixLevel("review_1")).toBeNull();
    expect(fixLevel("fixing_1")).toBeNull();
  });

  it("selfFixLevel extracts level from self_fix_N stages", () => {
    expect(selfFixLevel("self_fix_1")).toBe(1);
    expect(selfFixLevel("self_fix_2")).toBe(2);
    expect(selfFixLevel("self_fixing_1")).toBeNull();
  });
});

describe("roleForStage", () => {
  it("maps all stages to correct roles", () => {
    expect(roleForStage("brainstorm")).toBe("brainstormer");
    expect(roleForStage("design")).toBe("designer");
    expect(roleForStage("plan")).toBe("planner");
    expect(roleForStage("dev")).toBe("developer");
    expect(roleForStage("review_1")).toBe("reviewer");
    expect(roleForStage("review_2")).toBe("reviewer");
    expect(roleForStage("review_3")).toBe("reviewer");
    expect(roleForStage("fix_1")).toBe("fixer");
    expect(roleForStage("fix_2")).toBe("fixer");
    expect(roleForStage("fix_3")).toBe("fixer");
    expect(roleForStage("self_fix_1")).toBe("reviewer");
    expect(roleForStage("self_fix_2")).toBe("reviewer");
    expect(roleForStage("self_fix_3")).toBe("reviewer");
    expect(roleForStage("verify")).toBe("verifier");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
  });
});

describe("transition — pre-dev stages", () => {
  it("brainstorm → design → plan → dev", () => {
    expect(transition("brainstorm", { type: "BRAINSTORM_COMPLETE", summary: "done" }, 1).nextStage).toBe("design");
    expect(transition("design",     { type: "DESIGN_COMPLETE",     summary: "done" }, 1).nextStage).toBe("plan");
    expect(transition("plan",       { type: "PLAN_COMPLETE",       summary: "done" }, 1).nextStage).toBe("dev");
  });
});

describe("transition — single review layer", () => {
  it("dev → review_1", () => {
    expect(transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("review_1 approved → done", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 1, 0, 3).nextStage
    ).toBe("done");
  });

  it("review_1 needs_changes, loops < max → fix_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 2, 3).nextStage
    ).toBe("fix_1");
  });

  it("review_1 needs_changes, loops >= max → self_fix_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 3, 3).nextStage
    ).toBe("self_fix_1");
  });

  it("fix_1 → review_1", () => {
    expect(transition("fix_1", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("self_fix_1 (last layer) → done", () => {
    expect(
      transition("self_fix_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 1, 0, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — two review layers", () => {
  it("review_1 approved → review_2", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage
    ).toBe("review_2");
  });

  it("review_2 approved → done", () => {
    expect(
      transition("review_2", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage
    ).toBe("done");
  });

  it("review_2 needs_changes, loops >= max → self_fix_2", () => {
    expect(
      transition("review_2", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 2, 3, 3).nextStage
    ).toBe("self_fix_2");
  });

  it("fix_2 → review_2", () => {
    expect(transition("fix_2", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 2, 0, 3).nextStage).toBe("review_2");
  });

  it("self_fix_1 (not last layer) → review_2", () => {
    expect(
      transition("self_fix_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("review_2");
  });

  it("self_fix_2 (last layer) → done", () => {
    expect(
      transition("self_fix_2", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — BLOCKED and FAILED", () => {
  it("always routes to blocked regardless of stage", () => {
    expect(transition("dev",        { type: "BLOCKED", summary: "missing context" }, 1, 0, 3).nextStage).toBe("blocked");
    expect(transition("review_2",   { type: "FAILED",  summary: "crash" },           2, 0, 3).nextStage).toBe("blocked");
    expect(transition("self_fix_1", { type: "BLOCKED", summary: "blocked" },         1, 0, 3).nextStage).toBe("blocked");
  });
});

describe("transition — verify stage", () => {
  it("verify pass → done", () => {
    expect(
      transition("verify", { type: "VERIFY_COMPLETE", outcome: "pass", summary: "ok" }, 1, 0, 3).nextStage
    ).toBe("done");
  });

  it("verify fail → fix_1", () => {
    expect(
      transition("verify", { type: "VERIFY_COMPLETE", outcome: "fail", summary: "tests failed" }, 1, 0, 3).nextStage
    ).toBe("fix_1");
  });
});
