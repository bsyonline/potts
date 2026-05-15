import { describe, expect, it } from "vitest";
import { selectSkillForRun } from "../src/runner/skill-selector.js";

describe("selectSkillForRun", () => {
  it("does not use first available skill for pipeline stages", () => {
    const result = selectSkillForRun({
      stage: "review",
      agentSkills: ["/a.md", "/b.md"],
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBeNull();
    expect(result.reason).toBe("no_skill");
    expect(result.fallback).toBe(false);
  });

  it("uses stage default when valid and no manual override", () => {
    const result = selectSkillForRun({
      stage: "review",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/b.md",
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/b.md");
    expect(result.selectedSkills).toEqual(["/b.md"]);
    expect(result.reason).toBe("stage_default");
    expect(result.fallback).toBe(false);
  });

  it("selects multiple stage skills in configured order", () => {
    const result = selectSkillForRun({
      stage: "fix",
      agentSkills: [],
      stageDefaultSkill: ["/receiving.md", "/debugging.md"],
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/receiving.md");
    expect(result.selectedSkills).toEqual(["/receiving.md", "/debugging.md"]);
    expect(result.reason).toBe("stage_default");
  });

  it("adds readable required companion skills after a stage default", () => {
    const result = selectSkillForRun({
      stage: "fix",
      agentSkills: [],
      stageDefaultSkill: "/receiving.md",
      requiredStageSkill: ["/receiving.md", "/debugging.md"],
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/receiving.md");
    expect(result.selectedSkills).toEqual(["/receiving.md", "/debugging.md"]);
  });

  it("ignores manual override and keeps stage default", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/a.md",
      manualOverrideSkill: "/b.md",
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/a.md");
    expect(result.reason).toBe("stage_default");
    expect(result.fallback).toBe(false);
  });

  it("rejects non-stage-default manual override for pipeline stages", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/a.md",
      manualOverrideSkill: "/b.md",
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/a.md");
    expect(result.reason).toBe("stage_default");
    expect(result.fallback).toBe(false);
  });

  it("does not fall back when configured stage default is invalid", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/missing.md",
      isReadable: (path) => path !== "/missing.md",
    });

    expect(result.selectedSkill).toBeNull();
    expect(result.reason).toBe("no_skill");
    expect(result.fallback).toBe(true);
  });

  it("falls back to required stage skill when stage default is missing", () => {
    const result = selectSkillForRun({
      stage: "review",
      agentSkills: [],
      requiredStageSkill: "/skills/requesting-code-review-pipeline/SKILL.md",
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/skills/requesting-code-review-pipeline/SKILL.md");
    expect(result.selectedSkills).toEqual(["/skills/requesting-code-review-pipeline/SKILL.md"]);
    expect(result.reason).toBe("stage_required_fallback");
    expect(result.fallback).toBe(true);
  });

  it("does not use required stage fallback when required skill is unreadable", () => {
    const result = selectSkillForRun({
      stage: "review",
      agentSkills: [],
      requiredStageSkill: "/skills/requesting-code-review-pipeline/SKILL.md",
      isReadable: () => false,
    });

    expect(result.selectedSkill).toBeNull();
    expect(result.reason).toBe("no_skill");
    expect(result.fallback).toBe(true);
  });

  it("returns no_skill when none is readable", () => {
    const result = selectSkillForRun({
      stage: "fix",
      agentSkills: ["/a.md"],
      isReadable: () => false,
    });

    expect(result.selectedSkill).toBeNull();
    expect(result.reason).toBe("no_skill");
    expect(result.fallback).toBe(false);
  });
});
