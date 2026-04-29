import { describe, expect, it } from "vitest";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "../src/github/labels.js";

describe("pipeline labels", () => {
  it("builds and reads pipeline labels", () => {
    expect(pipelineLabel("review_1")).toBe("pipeline:review_1");
    expect(readPipelineStage(["priority:high", "pipeline:fix_1"])).toBe("fix_1");
  });

  it("normalizes old stage names via alias map", () => {
    expect(readPipelineStage(["pipeline:fixing_1"])).toBe("fix_1");
    expect(readPipelineStage(["pipeline:fixing_2"])).toBe("fix_2");
    expect(readPipelineStage(["pipeline:fixing_3"])).toBe("fix_3");
    expect(readPipelineStage(["pipeline:self_fixing_1"])).toBe("self_fix_1");
    expect(readPipelineStage(["pipeline:self_fixing_2"])).toBe("self_fix_2");
    expect(readPipelineStage(["pipeline:self_fixing_3"])).toBe("self_fix_3");
    expect(readPipelineStage(["pipeline:in_dev"])).toBe("dev");
    expect(readPipelineStage(["pipeline:verifying"])).toBe("verify");
  });

  it("reads priority rank", () => {
    expect(readPriorityRank(["priority:medium"])).toBe(2);
    expect(readPriorityRank([])).toBe(0);
  });
});
