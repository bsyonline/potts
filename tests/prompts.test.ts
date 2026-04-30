import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/runner/prompts.js";

describe("buildPrompt", () => {
  it("builds a review prompt", () => {
    const prompt = buildPrompt("reviewer", "review", {
      number: 7,
      title: "Add coordinator",
      labels: ["pipeline:review"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/7"
    });

    expect(prompt).toContain("Perform a concise code review");
    expect(prompt).toContain("REVIEW_COMPLETE");
    expect(prompt).toContain("Do not ask clarifying questions");
    expect(prompt).toContain('"type":"BLOCKED"');
  });

  it("builds a dev prompt", () => {
    const prompt = buildPrompt("developer", "dev", {
      number: 1,
      title: "Add hello endpoint",
      labels: ["pipeline:dev"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/1"
    });

    expect(prompt).toContain("An empty or greenfield repository is not, by itself, a blocker.");
    expect(prompt).toContain("bootstrap the minimum project structure needed");
    expect(prompt).toContain("DEV_COMPLETE");
  });

  it("builds a fix prompt with injected review context", () => {
    const prompt = buildPrompt(
      "fixer",
      "fix",
      {
        number: 1,
        title: "Add hello endpoint",
        labels: ["pipeline:fix"],
        createdAt: "2026-04-23T08:00:00Z",
        htmlUrl: "https://example.test/issues/1"
      },
      "Latest review summary:\nStatus update: review"
    );

    expect(prompt).toContain("Latest review summary:");
    expect(prompt).toContain("Prefer using the provided review summary");
    expect(prompt).toContain("FIX_COMPLETE");
  });

  it("builds a verify prompt", () => {
    const prompt = buildPrompt("verifier", "dev", {
      number: 3,
      title: "Document local development startup",
      labels: ["pipeline:dev"],
      createdAt: "2026-04-24T02:00:00Z",
      htmlUrl: "https://example.test/issues/3"
    });

    // verifier role falls through to the default verification policy
    expect(prompt).toContain("Verification policy:");
    expect(prompt).toContain("PASS only when tests/verification commands pass");
    expect(prompt).toContain('"type":"VERIFY_COMPLETE"');
  });
});
