import { describe, expect, it } from "vitest";
import { buildStageSummary, findAllReviewSummaries, findLatestReviewSummary } from "../src/github/comments.js";

describe("buildStageSummary", () => {
  it("renders a concise issue comment", () => {
    const summary = buildStageSummary("reviewer", "review", {
      type: "REVIEW_COMPLETE",
      outcome: "needs_changes",
      summary: "2 blockers found"
    });

    expect(summary).toContain("Status update: review");
    expect(summary).toContain("Outcome: needs_changes");
  });
});

describe("findLatestReviewSummary", () => {
  it("returns null for empty comment list", () => {
    expect(findLatestReviewSummary([])).toBeNull();
  });

  it("returns null when no comment has REVIEW_COMPLETE signal", () => {
    const comments = ["Status update: review\nRole: reviewer\nSignal: BLOCKED\nSummary: missing context"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns null when comment has REVIEW_COMPLETE but no review stage header", () => {
    const comments = ["Some other comment\nSignal: REVIEW_COMPLETE\nSummary: looks good"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns the matching review comment", () => {
    const comment = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the types";
    expect(findLatestReviewSummary([comment])).toBe(comment);
  });

  it("returns the latest review comment when multiple exist", () => {
    const r1 = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: approved\nSummary: ok";
    const r2 = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the return type";
    expect(findLatestReviewSummary([r1, r2])).toBe(r2);
  });

  it("handles old-style review_N comments for backward compat", () => {
    const old = "Status update: review_1\nRole: reviewer\nSignal: REVIEW_COMPLETE\nSummary: ok";
    expect(findLatestReviewSummary([old])).toBe(old);
  });
});

describe("findAllReviewSummaries", () => {
  it("returns empty array when no review comments exist", () => {
    expect(findAllReviewSummaries([])).toEqual([]);
    const nonReview = ["Status update: dev\nSignal: DEV_COMPLETE\nSummary: done"];
    expect(findAllReviewSummaries(nonReview)).toEqual([]);
  });

  it("returns all REVIEW_COMPLETE comments in order", () => {
    const r1 = "Status update: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix A";
    const fix = "Status update: fix\nSignal: FIX_COMPLETE\nSummary: addressed";
    const r2 = "Status update: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix B";
    expect(findAllReviewSummaries([r1, fix, r2])).toEqual([r1, r2]);
  });

  it("handles old-style review_N comments for backward compat", () => {
    const old = "Status update: review_1\nSignal: REVIEW_COMPLETE\nSummary: first pass";
    expect(findAllReviewSummaries([old])).toEqual([old]);
  });
});
