import { describe, expect, it } from "vitest";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "../src/github/labels.js";

describe("pipeline labels", () => {
  it("builds and reads pipeline labels", () => {
    expect(pipelineLabel("review_1")).toBe("pipeline:review_1");
    expect(readPipelineStage(["priority:high", "pipeline:fixing_1"])).toBe("fixing_1");
  });

  it("reads priority rank", () => {
    expect(readPriorityRank(["priority:medium"])).toBe(2);
    expect(readPriorityRank([])).toBe(0);
  });
});
