import { describe, expect, it } from "vitest";
import { transition } from "../src/pipeline/state-machine.js";
describe("coordinator flow", () => {
    it("walks dev to done through review and fix loops", () => {
        let stage = transition("in_dev", { type: "DEV_COMPLETE", summary: "dev done" }).nextStage;
        expect(stage).toBe("in_review");
        stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }).nextStage;
        expect(stage).toBe("fixing_review");
        stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }).nextStage;
        expect(stage).toBe("in_review");
        stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "looks good" }).nextStage;
        expect(stage).toBe("done");
    });
});
