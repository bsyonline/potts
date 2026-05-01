import { describe, expect, it } from "vitest";
import { buildFinalPromptForTest, formatSkillDecisionLog } from "../src/runner/agent-runner.js";

describe("agent-runner single skill prompt", () => {
  it("injects only selected skill content", () => {
    const prompt = buildFinalPromptForTest({
      selectedSkillPath: "/a.md",
      selectedSkillContent: "skill-a-content",
      agentPrompt: "agent-prompt",
      basePrompt: "base-prompt",
    });

    expect(prompt).toContain("--- skill: /a.md ---");
    expect(prompt).toContain("skill-a-content");
    expect(prompt).toContain("agent-prompt");
    expect(prompt).toContain("base-prompt");
  });

  it("formats deterministic decision log line", () => {
    const line = formatSkillDecisionLog({
      selectedSkill: "/a.md",
      reason: "stage_default",
      stage: "dev",
      fallback: false,
    });

    expect(line).toBe("skill_selected=/a.md reason=stage_default stage=dev fallback=false");
  });
});
