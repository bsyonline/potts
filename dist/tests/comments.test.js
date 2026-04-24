import { describe, expect, it } from "vitest";
import { buildStageSummary } from "../src/github/comments.js";
describe("buildStageSummary", () => {
    it("renders a concise issue comment", () => {
        const summary = buildStageSummary("review", "in_review", {
            type: "REVIEW_COMPLETE",
            outcome: "needs_changes",
            summary: "2 blockers found"
        });
        expect(summary).toContain("Status update: in_review");
        expect(summary).toContain("Outcome: needs_changes");
    });
});
