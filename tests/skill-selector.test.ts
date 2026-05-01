import { describe, expect, it } from "vitest";
import { selectSkillForRun } from "../src/runner/skill-selector.js";

describe("selectSkillForRun", () => {
  it("uses manual override when valid", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/a.md",
      manualOverrideSkill: "/b.md",
      isReadable: () => true,
    });

    expect(result.selectedSkill).toBe("/b.md");
    expect(result.reason).toBe("manual_override");
    expect(result.fallback).toBe(false);
  });

  it("falls back from invalid stage default to first available", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/missing.md",
      isReadable: (path) => path !== "/missing.md",
    });

    expect(result.selectedSkill).toBe("/a.md");
    expect(result.reason).toBe("first_available");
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
