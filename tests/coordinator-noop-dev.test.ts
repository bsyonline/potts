import { describe, expect, it } from "vitest";
import {
  buildDevCompletionCommitBody,
  shouldAutoCompleteNoopDev,
  shouldBootstrapStageLaneSession,
  shouldPushBranchForPr,
} from "../src/coordinator.js";
import { validatePrBodySections } from "../src/git/workflow.js";

describe("shouldAutoCompleteNoopDev", () => {
  it("returns true for DEV_COMPLETE with no committed changes and no branch diff", () => {
    expect(shouldAutoCompleteNoopDev("dev", "DEV_COMPLETE", false, false)).toBe(true);
  });

  it("returns false when stage is not dev", () => {
    expect(shouldAutoCompleteNoopDev("fix", "DEV_COMPLETE", false, false)).toBe(false);
  });

  it("returns false when signal is not DEV_COMPLETE", () => {
    expect(shouldAutoCompleteNoopDev("dev", "BLOCKED", false, false)).toBe(false);
  });

  it("returns false when there are committed changes", () => {
    expect(shouldAutoCompleteNoopDev("dev", "DEV_COMPLETE", true, false)).toBe(false);
  });

  it("returns false when branch is ahead", () => {
    expect(shouldAutoCompleteNoopDev("dev", "DEV_COMPLETE", false, true)).toBe(false);
  });
});

describe("shouldPushBranchForPr", () => {
  it("returns true when current run created a commit", () => {
    expect(shouldPushBranchForPr(true, false)).toBe(true);
  });

  it("returns true when branch is ahead even without a new commit this run", () => {
    expect(shouldPushBranchForPr(false, true)).toBe(true);
  });

  it("returns false when branch has no work", () => {
    expect(shouldPushBranchForPr(false, false)).toBe(false);
  });
});

describe("buildDevCompletionCommitBody", () => {
  it("builds a body with all required PR sections", () => {
    const body = buildDevCompletionCommitBody(
      { number: 7, title: "Add health route" },
      "verified_by: npm test (exit 0)"
    );

    expect(validatePrBodySections(body).ok).toBe(true);
    expect(body).toContain("verified_by: npm test (exit 0)");
  });
});

describe("shouldBootstrapStageLaneSession", () => {
  it("bootstraps for claude on first dev run", () => {
    expect(shouldBootstrapStageLaneSession("dev", "dev", "claude", null)).toBe(true);
  });

  it("bootstraps for opencode on first dev run", () => {
    expect(shouldBootstrapStageLaneSession("dev", "dev", "opencode", null)).toBe(true);
  });

  it("bootstraps for codex on first dev run", () => {
    expect(shouldBootstrapStageLaneSession("dev", "dev", "codex", null)).toBe(true);
  });

  it("does not bootstrap when session already exists", () => {
    expect(shouldBootstrapStageLaneSession("dev", "dev", "opencode", "sess-1")).toBe(false);
  });

  it("bootstraps first review run on review lane", () => {
    expect(shouldBootstrapStageLaneSession("review", "review", "claude", null)).toBe(true);
  });

  it("does not bootstrap outside stage lane pairs", () => {
    expect(shouldBootstrapStageLaneSession("fix", "dev", "opencode", null)).toBe(false);
    expect(shouldBootstrapStageLaneSession("review", "dev", "claude", null)).toBe(false);
  });
});
