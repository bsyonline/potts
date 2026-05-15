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

    expect(prompt).toContain("Perform a rigorous code review equivalent to requesting-code-review-pipeline quality.");
    expect(prompt).toContain("Evaluate correctness, regressions, tests, and safety/maintainability.");
    expect(prompt).toContain("blocker_1");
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

    expect(prompt).toContain("Development policy: strict TDD (red -> green -> refactor) for every behavior change.");
    expect(prompt).toContain("Write or update a failing test first");
    expect(prompt).toContain("Empty or greenfield repositories are not blockers");
    expect(prompt).toContain("DEV_COMPLETE");
    expect(prompt).toContain("Documentation-only tasks are valid dev work");
    expect(prompt).toContain("Do not emit BLOCKED only because a task is documentation-only");
    expect(prompt).not.toContain('"summary":"..."');
  });

  it("builds a dev prompt with json-object protocol", () => {
    const prompt = buildPrompt("developer", "dev", {
      number: 2,
      title: "Add structured output",
      labels: ["pipeline:dev"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/2"
    }, undefined, "json-object");

    expect(prompt).toContain("exactly one JSON object");
    expect(prompt).toContain("Do not wrap in markdown fences");
    expect(prompt).not.toContain("POTTS_SIGNAL_BEGIN");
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
    expect(prompt).toContain("context-bound to the original developer for this issue");
    expect(prompt).toContain("Add or update tests for each fixed behavior");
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
    expect(prompt).not.toContain('"summary":"..."');
  });
});
