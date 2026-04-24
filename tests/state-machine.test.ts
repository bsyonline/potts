import { describe, expect, it } from "vitest";
import { fixingLevel, reviewLevel, roleForStage, selfFixingLevel, transition } from "../src/pipeline/state-machine.js";

describe("stage level helpers", () => {
  it("reviewLevel extracts level number from review stages", () => {
    expect(reviewLevel("review_1")).toBe(1);
    expect(reviewLevel("review_2")).toBe(2);
    expect(reviewLevel("review_3")).toBe(3);
    expect(reviewLevel("fixing_1")).toBeNull();
    expect(reviewLevel("in_dev")).toBeNull();
  });

  it("fixingLevel extracts level from fixing stages", () => {
    expect(fixingLevel("fixing_1")).toBe(1);
    expect(fixingLevel("fixing_3")).toBe(3);
    expect(fixingLevel("review_1")).toBeNull();
  });

  it("selfFixingLevel extracts level from self_fixing stages", () => {
    expect(selfFixingLevel("self_fixing_1")).toBe(1);
    expect(selfFixingLevel("self_fixing_2")).toBe(2);
    expect(selfFixingLevel("review_1")).toBeNull();
  });
});

describe("roleForStage", () => {
  it("maps all stages to correct roles", () => {
    expect(roleForStage("in_dev")).toBe("dev");
    expect(roleForStage("review_1")).toBe("review");
    expect(roleForStage("review_2")).toBe("review");
    expect(roleForStage("review_3")).toBe("review");
    expect(roleForStage("fixing_1")).toBe("fix");
    expect(roleForStage("fixing_2")).toBe("fix");
    expect(roleForStage("fixing_3")).toBe("fix");
    expect(roleForStage("self_fixing_1")).toBe("review");
    expect(roleForStage("self_fixing_2")).toBe("review");
    expect(roleForStage("self_fixing_3")).toBe("review");
    expect(roleForStage("verifying")).toBe("verify");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
  });
});

describe("transition — single review layer", () => {
  it("in_dev → review_1", () => {
    expect(transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("review_1 approved → done", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 1, 0, 3).nextStage
    ).toBe("done");
  });

  it("review_1 needs_changes, loops < max → fixing_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 2, 3).nextStage
    ).toBe("fixing_1");
  });

  it("review_1 needs_changes, loops >= max → self_fixing_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 3, 3).nextStage
    ).toBe("self_fixing_1");
  });

  it("fixing_1 → review_1", () => {
    expect(transition("fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("self_fixing_1 (last layer) → done", () => {
    expect(
      transition("self_fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 1, 0, 3).nextStage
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

  it("review_2 needs_changes, loops >= max → self_fixing_2", () => {
    expect(
      transition("review_2", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 2, 3, 3).nextStage
    ).toBe("self_fixing_2");
  });

  it("fixing_2 → review_2", () => {
    expect(transition("fixing_2", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 2, 0, 3).nextStage).toBe("review_2");
  });

  it("self_fixing_1 (not last layer) → review_2", () => {
    expect(
      transition("self_fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("review_2");
  });

  it("self_fixing_2 (last layer) → done", () => {
    expect(
      transition("self_fixing_2", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — BLOCKED and FAILED", () => {
  it("always routes to blocked regardless of stage", () => {
    expect(transition("in_dev", { type: "BLOCKED", summary: "missing context" }, 1, 0, 3).nextStage).toBe("blocked");
    expect(transition("review_2", { type: "FAILED", summary: "crash" }, 2, 0, 3).nextStage).toBe("blocked");
    expect(transition("self_fixing_1", { type: "BLOCKED", summary: "blocked" }, 1, 0, 3).nextStage).toBe("blocked");
  });
});

describe("transition — verifying stage", () => {
  it("verifying pass → done", () => {
    expect(
      transition("verifying", { type: "VERIFY_COMPLETE", outcome: "pass", summary: "ok" }, 1, 0, 3).nextStage
    ).toBe("done");
  });

  it("verifying fail → fixing_1", () => {
    expect(
      transition("verifying", { type: "VERIFY_COMPLETE", outcome: "fail", summary: "tests failed" }, 1, 0, 3).nextStage
    ).toBe("fixing_1");
  });
});

describe("transition — terminal stages throw", () => {
  it("throws for todo, blocked, done", () => {
    for (const s of ["todo", "blocked", "done"] as import("../src/types.js").PipelineStage[]) {
      expect(() => transition(s, { type: "DEV_COMPLETE", summary: "x" }, 1)).toThrow("unsupported transition");
    }
  });
});
