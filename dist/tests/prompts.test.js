import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/runner/prompts.js";
describe("buildPrompt", () => {
    it("builds a review prompt with superpowers guidance and a fixed signal", () => {
        const prompt = buildPrompt("review", "in_review", {
            number: 7,
            title: "Add coordinator",
            labels: ["pipeline:in_review"],
            createdAt: "2026-04-23T08:00:00Z",
            htmlUrl: "https://example.test/issues/7"
        });
        expect(prompt).toContain("Perform a concise code review");
        expect(prompt).toContain("REVIEW_COMPLETE");
        expect(prompt).toContain("Do not ask clarifying questions");
        expect(prompt).toContain("\"type\":\"BLOCKED\"");
    });
    it("builds a dev prompt that blocks quickly when repo context is missing", () => {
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
    it("injects review context into the fix prompt", () => {
        const prompt = buildPrompt("fix", "fixing_review", {
            number: 1,
            title: "Add hello endpoint",
            labels: ["pipeline:fixing_review"],
            createdAt: "2026-04-23T08:00:00Z",
            htmlUrl: "https://example.test/issues/1"
        }, "Latest review summary:\nStatus update: in_review");
        expect(prompt).toContain("Latest review summary:");
        expect(prompt).toContain("Prefer using the provided review summary");
        expect(prompt).toContain("FIX_REVIEW_COMPLETE");
    });
    it("builds a verify prompt with explicit pass/fail/blocked policy", () => {
        const prompt = buildPrompt("verify", "verifying", {
            number: 3,
            title: "Document local development startup",
            labels: ["pipeline:verifying"],
            createdAt: "2026-04-24T02:00:00Z",
            htmlUrl: "https://example.test/issues/3"
        });
        expect(prompt).toContain("Verification policy:");
        expect(prompt).toContain("PASS only when tests/verification commands pass");
        expect(prompt).toContain("If local HTTP socket binding is denied");
        expect(prompt).toContain("\"type\":\"VERIFY_COMPLETE\"");
    });
});
