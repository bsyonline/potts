import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, afterEach } from "vitest";
import { loadConfig, BACKENDS } from "../src/config.js";

describe("loadConfig", () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true });
    delete process.env.GITHUB_TOKEN;
  });

  it("loads defaults from minimal TOML", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "owner"
repo  = "repo"

[coordinator]
workspace = "/tmp/ws"

[agent]
backend = "codex"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.githubToken).toBe("token");
    expect(config.baseBranch).toBe("main");
    expect(config.gitRemote).toBe("origin");
    expect(config.pollIntervalMs).toBe(5000);
    expect(config.agentTimeoutMs).toBe(0);
    expect(config.agentIdleTimeoutMs).toBe(300000);
    expect(config.agentMaxRetries).toBe(3);
    expect(config.reviewLayers).toBe(1);
    expect(config.maxReviewFixLoops).toBe(3);
    expect(config.reviewCommands[0]).toContain("codex");
    expect(config.reviewCommands[1]).toContain("codex");
    expect(config.reviewCommands[2]).toContain("codex");
    expect(config.fixCommands[0]).toContain("codex");
  });

  it("per-level model overrides apply to the correct index", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
review_layers = 2
max_review_fix_loops = 2

[agent]
backend = "opencode"
model = "base/model"

[agent.review_2]
model = "premium/model"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.reviewLayers).toBe(2);
    expect(config.maxReviewFixLoops).toBe(2);
    expect(config.reviewCommands[0]).toContain("base/model");
    expect(config.reviewCommands[1]).toContain("premium/model");
    expect(config.reviewCommands[2]).toContain("base/model");
    expect(config.fixCommands[0]).toContain("base/model");
    expect(config.fixCommands[1]).toContain("base/model");
    expect(config.fixCommands[2]).toContain("base/model");
  });

  it("clamps reviewLayers to 1-3 and maxReviewFixLoops minimum to 1", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
review_layers = 4
max_review_fix_loops = 0

[agent]
backend = "codex"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.reviewLayers).toBe(3);
    expect(config.maxReviewFixLoops).toBe(1);
  });
});

describe("BACKENDS", () => {
  it("exports all three backends", () => {
    expect(Object.keys(BACKENDS).sort()).toEqual(["claude", "codex", "opencode"]);
  });

  it("codex ignores model", () => {
    const cmd = BACKENDS.codex("anything");
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("$AGENT_PROMPT");
    expect(cmd).not.toContain("anything");
  });

  it("opencode includes model when provided", () => {
    const cmd = BACKENDS.opencode("claude-sonnet-4-6");
    expect(cmd).toContain("opencode run");
    expect(cmd).toContain("claude-sonnet-4-6");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("opencode omits --model when not provided", () => {
    const cmd = BACKENDS.opencode();
    expect(cmd).toContain("opencode run");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("claude includes model when provided", () => {
    const cmd = BACKENDS.claude("claude-opus-4-7");
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).toContain("claude-opus-4-7");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("claude omits --model when not provided", () => {
    const cmd = BACKENDS.claude();
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("$AGENT_PROMPT");
  });
});
