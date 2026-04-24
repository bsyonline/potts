import { describe, expect, it } from "vitest";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "../src/github/labels.js";
describe("pipeline labels", () => {
    it("builds and reads pipeline labels", () => {
        expect(pipelineLabel("in_review")).toBe("pipeline:in_review");
        expect(readPipelineStage(["priority:high", "pipeline:fixing_review"])).toBe("fixing_review");
    });
    it("reads priority rank", () => {
        expect(readPriorityRank(["priority:medium"])).toBe(2);
        expect(readPriorityRank([])).toBe(0);
    });
});
