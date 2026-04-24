import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/runner/prompts.js";

describe("buildPrompt", () => {
  it("builds a review prompt", () => {
    const prompt = buildPrompt("review", "review_1", {
      number: 7,
      title: "Add coordinator",
      labels: ["pipeline:review_1"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/7"
    });

    expect(prompt).toContain("Perform a concise code review");
    expect(prompt).toContain("REVIEW_COMPLETE");
    expect(prompt).toContain("Do not ask clarifying questions");
    expect(prompt).toContain("\"type\":\"BLOCKED\"");
  });

  it("builds a dev prompt", () => {
    const prompt = buildPrompt("dev", "in_dev", {
      number: 1,
      title: "Add hello endpoint",
      labels: ["pipeline:in_dev"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/1"
    });

    expect(prompt).toContain("An empty or greenfield repository is not, by itself, a blocker.");
    expect(prompt).toContain("bootstrap the minimum project structure needed");
    expect(prompt).toContain("DEV_COMPLETE");
  });

  it("builds a fix prompt with injected review context", () => {
    const prompt = buildPrompt(
      "fix",
      "fixing_1",
      {
        number: 1,
        title: "Add hello endpoint",
        labels: ["pipeline:fixing_1"],
        createdAt: "2026-04-23T08:00:00Z",
        htmlUrl: "https://example.test/issues/1"
      },
      "Latest review summary:\nStatus update: review_1"
    );

    expect(prompt).toContain("Latest review summary:");
    expect(prompt).toContain("Prefer using the provided review summary");
    expect(prompt).toContain("FIX_REVIEW_COMPLETE");
  });

  it("builds a self_fix prompt that bypasses review and applies feedback directly", () => {
    const prompt = buildPrompt("review", "self_fixing_1", {
      number: 5,
      title: "Add caching layer",
      labels: ["pipeline:self_fixing_1"],
      createdAt: "2026-04-24T10:00:00Z",
      htmlUrl: "https://example.test/issues/5"
    });

    expect(prompt).toContain("directly applying your own review feedback");
    expect(prompt).toContain("FIX_REVIEW_COMPLETE");
    expect(prompt).not.toContain("Perform a concise code review");
  });

  it("builds a verify prompt", () => {
    const prompt = buildPrompt("verify", "verifying", {
      number: 3,
      title: "Document local development startup",
      labels: ["pipeline:verifying"],
      createdAt: "2026-04-24T02:00:00Z",
      htmlUrl: "https://example.test/issues/3"
    });

    expect(prompt).toContain("Verification policy:");
    expect(prompt).toContain("PASS only when tests/verification commands pass");
    expect(prompt).toContain("\"type\":\"VERIFY_COMPLETE\"");
  });
});
