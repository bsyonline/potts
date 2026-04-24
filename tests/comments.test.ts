import { describe, expect, it } from "vitest";
import { buildStageSummary, findLatestReviewSummary } from "../src/github/comments.js";

describe("buildStageSummary", () => {
  it("renders a concise issue comment", () => {
    const summary = buildStageSummary("review", "review_1", {
      type: "REVIEW_COMPLETE",
      outcome: "needs_changes",
      summary: "2 blockers found"
    });

    expect(summary).toContain("Status update: review_1");
    expect(summary).toContain("Outcome: needs_changes");
  });
});

describe("findLatestReviewSummary", () => {
  it("returns null for empty comment list", () => {
    expect(findLatestReviewSummary([])).toBeNull();
  });

  it("returns null when no comment has REVIEW_COMPLETE signal", () => {
    const comments = ["Status update: review_1\nRole: review\nSignal: BLOCKED\nSummary: missing context"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns null when comment has REVIEW_COMPLETE but no stage header", () => {
    const comments = ["Some other comment\nSignal: REVIEW_COMPLETE\nSummary: looks good"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns the matching review comment", () => {
    const comment = "Status update: review_1\nRole: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the types";
    expect(findLatestReviewSummary([comment])).toBe(comment);
  });

  it("returns the latest review comment when multiple levels are present", () => {
    const r1 = "Status update: review_1\nRole: review\nSignal: REVIEW_COMPLETE\nOutcome: approved\nSummary: ok";
    const r2 = "Status update: review_2\nRole: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the return type";
    expect(findLatestReviewSummary([r1, r2])).toBe(r2);
  });

  it("returns the last matching comment when multiple review_1 comments exist", () => {
    const first = "Status update: review_1\nRole: review\nSignal: REVIEW_COMPLETE\nSummary: first pass";
    const second = "Status update: review_1\nRole: review\nSignal: REVIEW_COMPLETE\nSummary: second pass";
    expect(findLatestReviewSummary([first, second])).toBe(second);
  });
});
