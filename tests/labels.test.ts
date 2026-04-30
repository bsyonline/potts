import { describe, expect, it } from "vitest";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "../src/github/labels.js";

describe("pipeline labels", () => {
  it("builds and reads pipeline labels", () => {
    expect(pipelineLabel("review")).toBe("pipeline:review");
    expect(readPipelineStage(["priority:high", "pipeline:fix"])).toBe("fix");
  });

  it("normalizes old numbered stage names to flat names", () => {
    expect(readPipelineStage(["pipeline:review_1"])).toBe("review");
    expect(readPipelineStage(["pipeline:review_2"])).toBe("review");
    expect(readPipelineStage(["pipeline:review_3"])).toBe("review");
    expect(readPipelineStage(["pipeline:fix_1"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fix_2"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fix_3"])).toBe("fix");
  });

  it("normalizes old legacy stage names", () => {
    expect(readPipelineStage(["pipeline:fixing_1"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fixing_2"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fixing_3"])).toBe("fix");
    expect(readPipelineStage(["pipeline:self_fixing_1"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fixing_2"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fixing_3"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fix_1"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fix_2"])).toBe("dev");
    expect(readPipelineStage(["pipeline:in_dev"])).toBe("dev");
    expect(readPipelineStage(["pipeline:verifying"])).toBe("blocked");
  });

  it("reads priority rank", () => {
    expect(readPriorityRank(["priority:medium"])).toBe(2);
    expect(readPriorityRank([])).toBe(0);
  });
});
