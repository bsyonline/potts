import { describe, expect, it } from "vitest";
import {
  applyNativeStructuredOutputArgsForTest,
  applySessionArgsForTest,
  backendSupportsNativeStructuredOutput,
  buildMissingPipelineSkillSignalOutputForTest,
  buildFinalPromptForTest,
  extractSignalEnvelope,
  extractSignalPayload,
  formatPromptLogBlock,
  formatSkillDecisionLog,
  inferSessionIdFromOutput,
  normalizeSkillsForBackend,
  shouldRetryWithoutSessionForTest,
  skillInvocationFromPathForTest,
} from "../src/runner/agent-runner.js";

describe("agent-runner single skill prompt", () => {
  it("maps SKILL.md path to slash invocation", () => {
    const invocation = skillInvocationFromPathForTest(
      "/Users/me/.copilot/skills/test-driven-development-pipeline/SKILL.md"
    );
    expect(invocation).toBe("/test-driven-development-pipeline");
  });

  it("returns null when path does not follow skills/<name>/SKILL.md", () => {
    const invocation = skillInvocationFromPathForTest("/workspace/skills/custom-review.md");
    expect(invocation).toBeNull();
  });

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

  it("injects multiple selected skills in order", () => {
    const prompt = buildFinalPromptForTest({
      selectedSkills: [
        { path: "/a.md", content: "skill-a-content" },
        { path: "/b.md", content: "skill-b-content" },
      ],
      basePrompt: "base-prompt",
    });

    expect(prompt.indexOf("skill-a-content")).toBeLessThan(prompt.indexOf("skill-b-content"));
    expect(prompt).toContain("base-prompt");
  });

  it("formats deterministic decision log line", () => {
    const line = formatSkillDecisionLog({
      selectedSkill: "/a.md",
      reason: "stage_default",
      stage: "dev",
      fallback: false,
      sessionId: "session-1",
    });

    expect(line).toBe("skill_selected=/a.md reason=stage_default stage=dev fallback=false session=session-1");
  });

  it("filters claude-path skills for opencode backend", () => {
    const skills = ["/Users/me/.claude/skills/debug/SKILL.md", "/Users/me/.codex/skills/plan/SKILL.md"];
    const selected = normalizeSkillsForBackend(skills, "opencode");
    expect(selected).toEqual([]);
  });

  it("remaps claude superpowers skill to opencode path for opencode", () => {
    const skills = ["/Users/me/.claude/plugins/cache/superpowers-marketplace/superpowers/5.0.7/skills/test-driven-development/SKILL.md"];
    const selected = normalizeSkillsForBackend(
      skills,
      "opencode",
      () => "/Users/me/.opencode/plugins/cache/openai-curated/superpowers/hash/skills/test-driven-development/SKILL.md"
    );
    expect(selected).toEqual([
      "/Users/me/.opencode/plugins/cache/openai-curated/superpowers/hash/skills/test-driven-development/SKILL.md",
    ]);
  });

  it("keeps opencode-path skills for opencode backend", () => {
    const skills = ["/Users/me/.opencode/skills/debug/SKILL.md"];
    const selected = normalizeSkillsForBackend(skills, "opencode");
    expect(selected).toEqual(skills);
  });

  it("formats final prompt log block", () => {
    const block = formatPromptLogBlock({
      stage: "dev",
      prompt: "final prompt",
      agentName: "Austin",
      backend: "opencode",
      model: "m1",
      kind: "final",
      timestamp: "2026-05-01T00:00:00.000Z",
    });

    expect(block).toContain("ts=2026-05-01T00:00:00.000Z stage=dev agent=Austin backend=opencode model=m1");
    expect(block).toContain("final_prompt_begin");
    expect(block).toContain("final prompt");
    expect(block).toContain("final_prompt_end");
  });

  it("injects --resume for claude backend", () => {
    const cmd = 'claude --dangerously-skip-permissions -p -- "$AGENT_PROMPT"';
    const withSession = applySessionArgsForTest(cmd, "claude", "123e4567-e89b-12d3-a456-426614174000");
    expect(withSession).toContain('--resume "$AGENT_SESSION_ID"');
  });

  it("injects --session-id for claude bootstrap mode", () => {
    const cmd = 'claude --dangerously-skip-permissions -p -- "$AGENT_PROMPT"';
    const withSession = applySessionArgsForTest(
      cmd,
      "claude",
      "123e4567-e89b-12d3-a456-426614174000",
      "session-id"
    );
    expect(withSession).toContain('--session-id "$AGENT_SESSION_ID"');
    expect(withSession).not.toContain('--resume "$AGENT_SESSION_ID"');
  });

  it("injects backend-native session args for codex/opencode", () => {
    const codexCmd = 'codex exec --full-auto -- "$AGENT_PROMPT"';
    const opencodeCmd = 'opencode run --dangerously-skip-permissions -- "$AGENT_PROMPT"';

    expect(applySessionArgsForTest(codexCmd, "codex", "x")).toBe(codexCmd);
    expect(applySessionArgsForTest(opencodeCmd, "opencode", "x")).toBe('opencode run -s "$AGENT_SESSION_ID" --dangerously-skip-permissions -- "$AGENT_PROMPT"');
  });

  it("does not append codex output schema to resume command", () => {
    const resumeCmd = 'codex resume "$AGENT_SESSION_ID" "$AGENT_PROMPT"';
    const withStructured = applyNativeStructuredOutputArgsForTest(resumeCmd, "codex", "json-object");
    expect(withStructured).toBe(resumeCmd);
  });

  it("does not append codex output schema to non-resume command", () => {
    const execCmd = 'codex exec --full-auto -- "$AGENT_PROMPT"';
    const withStructured = applyNativeStructuredOutputArgsForTest(execCmd, "codex", "json-object");
    expect(withStructured).toBe(execCmd);
  });

  it("infers codex session id from UUID in output", () => {
    const out = "session restored: 123e4567-e89b-42d3-a456-426614174000";
    expect(inferSessionIdFromOutput(out, "codex")).toBe("123e4567-e89b-42d3-a456-426614174000");
  });

  it("infers opencode session id from explicit marker", () => {
    const out = "Run done\nsession_id: opn_abc123xyz";
    expect(inferSessionIdFromOutput(out, "opencode")).toBe("opn_abc123xyz");
  });

  it("builds blocked signal payload for missing pipeline skill", () => {
    const output = buildMissingPipelineSkillSignalOutputForTest("review", "/missing/skill/SKILL.md");
    const body = output.match(/```signal\s*([\s\S]*?)```/m)?.[1];
    expect(body).toBeTruthy();
    const signal = JSON.parse(body!);

    expect(signal.type).toBe("BLOCKED");
    expect(signal.code).toBe("missing_pipeline_skills");
    expect(signal.action).toBe("open_skills_page");
    expect(signal.detailsUrl).toBe("potts://skills");
    expect(signal.missingSkills).toEqual(
      expect.arrayContaining([
        "/missing/skill/SKILL.md",
        expect.stringContaining("skills/requesting-code-review-pipeline/SKILL.md"),
      ])
    );
  });

  it("marks stale claude session errors as retryable", () => {
    const err = "agent process failed with exit code 1; recent output:\nNo conversation found with session ID: 56cf8350-d4c8-45ff-9ffc-3333a4e7cfc9";
    expect(shouldRetryWithoutSessionForTest(err, "claude", "56cf8350-d4c8-45ff-9ffc-3333a4e7cfc9")).toBe(true);
  });

  it("does not mark generic failures as retryable", () => {
    const err = "agent process failed with exit code 1; recent output:\nAuthentication failed";
    expect(shouldRetryWithoutSessionForTest(err, "claude", "56cf8350-d4c8-45ff-9ffc-3333a4e7cfc9")).toBe(false);
  });

  it("extracts payload from POTTS signal envelope", () => {
    const output = [
      "some preface",
      "POTTS_SIGNAL_BEGIN",
      '{"type":"DEV_COMPLETE","summary":"done"}',
      "POTTS_SIGNAL_END",
    ].join("\n");

    expect(extractSignalEnvelope(output)).toBe('{"type":"DEV_COMPLETE","summary":"done"}');
  });

  it("throws when POTTS signal envelope is missing", () => {
    expect(() => extractSignalEnvelope("plain output")).toThrow("agent output missing POTTS signal envelope begin marker");
  });

  it("picks the last POTTS envelope when streaming agents emit duplicates", () => {
    const output = [
      "POTTS_SIGNAL_BEGIN",
      '{"type":"BLOCKED","summary":"..."}',
      "POTTS_SIGNAL_END",
      "tokens used 100",
      "POTTS_SIGNAL_BEGIN",
      '{"type":"REVIEW_COMPLETE","outcome":"approved","summary":"final"}',
      "POTTS_SIGNAL_END",
    ].join("\n");

    expect(extractSignalEnvelope(output)).toBe('{"type":"REVIEW_COMPLETE","outcome":"approved","summary":"final"}');
  });

  it("preserves escaped quotes inside summary when payload is already valid JSON", () => {
    const payload = '{"type":"DEV_COMPLETE","summary":"Added /health route returning JSON body {\\"status\\":\\"ok\\"}"}';
    const output = ["POTTS_SIGNAL_BEGIN", payload, "POTTS_SIGNAL_END"].join("\n");

    const result = extractSignalPayload(output);
    const parsed = JSON.parse(result);

    expect(parsed.type).toBe("DEV_COMPLETE");
    expect(parsed.summary).toBe('Added /health route returning JSON body {"status":"ok"}');
  });

  it("ignores legacy signal blocks from skill template dumps and prefers final block", () => {
    const output = [
      "executing tool: cat SKILL.md",
      "If blocked:",
      "```signal",
      '{"type":"BLOCKED","summary":"..."}',
      "```",
      "after review:",
      "```signal",
      '{"type":"REVIEW_COMPLETE","outcome":"approved","summary":"actual"}',
      "```",
    ].join("\n");

    expect(extractSignalPayload(output)).toBe('{"type":"REVIEW_COMPLETE","outcome":"approved","summary":"actual"}');
  });

  it("falls back to legacy signal block when envelope is missing", () => {
    const output = [
      "noise",
      "```signal",
      '{"type":"DEV_COMPLETE","summary":"ok"}',
      "```",
    ].join("\n");

    expect(extractSignalPayload(output)).toBe('{"type":"DEV_COMPLETE","summary":"ok"}');
  });

  it("falls back to raw JSON payload when envelope is missing", () => {
    expect(extractSignalPayload('{"type":"DEV_COMPLETE","summary":"ok"}')).toBe('{"type":"DEV_COMPLETE","summary":"ok"}');
  });

  it("extracts envelope payload embedded in JSON event output", () => {
    const output = [
      JSON.stringify({ event: "token", text: "working..." }),
      JSON.stringify({
        event: "assistant_message",
        content: [
          {
            type: "text",
            text: [
              "POTTS_SIGNAL_BEGIN",
              '{"type":"DEV_COMPLETE","summary":"done"}',
              "POTTS_SIGNAL_END",
            ].join("\\n"),
          },
        ],
      }),
    ].join("\n");

    expect(extractSignalPayload(output)).toBe('{"type":"DEV_COMPLETE","summary":"done"}');
  });

  it("extracts raw signal JSON embedded in JSON event output", () => {
    const output = [
      JSON.stringify({ event: "assistant_message", text: "{\"type\":\"BLOCKED\",\"summary\":\"missing context\"}" }),
    ].join("\n");

    expect(extractSignalPayload(output)).toBe('{"type":"BLOCKED","summary":"missing context"}');
  });

  it("synthesizes BLOCKED payload when no parseable signal exists", () => {
    const payload = extractSignalPayload("implementation notes without any signal structure");
    const signal = JSON.parse(payload);

    expect(signal.type).toBe("BLOCKED");
    expect(signal.summary).toContain("signal protocol violation");
  });

  it("reports native structured output capability per backend", () => {
    expect(backendSupportsNativeStructuredOutput("claude")).toBe(true);
    expect(backendSupportsNativeStructuredOutput("codex")).toBe(false);
    expect(backendSupportsNativeStructuredOutput("opencode")).toBe(false);
  });
});
