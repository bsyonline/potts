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
    expect(config.maxReviewFixLoops).toBe(3);
    expect(config.skillsDir).toBe(join(tmpDir, "skills"));
    expect(config.reviewCommand).toContain("codex");
    expect(config.fixCommand).toContain("codex");
  });

  it("loads skills dir relative to the config file", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[skills]
dir = "../potts-skills"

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

    expect(config.skillsDir).toBe(join(tmpDir, "..", "potts-skills"));
  });

  it("per-stage model override applies to review and fix commands", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
max_review_fix_loops = 2

[agent]
backend = "opencode"
model = "base/model"

[agent.review]
model = "premium/model"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.maxReviewFixLoops).toBe(2);
    expect(config.reviewCommand).toContain("premium/model");
    expect(config.fixCommand).toContain("base/model");
  });

  it("maxReviewFixLoops minimum is 1", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
max_review_fix_loops = 0

[agent]
backend = "codex"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.maxReviewFixLoops).toBe(1);
  });
});

describe("BACKENDS", () => {
  it("exports all three backends", () => {
    expect(Object.keys(BACKENDS).sort()).toEqual(["claude", "codex", "opencode"]);
  });

  it("codex includes model when provided", () => {
    const cmd = BACKENDS.codex("gpt-4o");
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
    expect(cmd).toContain("--model gpt-4o");
  });

  it("codex omits --model when not provided", () => {
    const cmd = BACKENDS.codex();
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
    expect(cmd).not.toContain("--model");
  });

  it("opencode includes model when provided", () => {
    const cmd = BACKENDS.opencode("claude-sonnet-4-6");
    expect(cmd).toContain("opencode run");
    expect(cmd).toContain("claude-sonnet-4-6");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
  });

  it("opencode omits --model when not provided", () => {
    const cmd = BACKENDS.opencode();
    expect(cmd).toContain("opencode run");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
  });

  it("claude includes model when provided", () => {
    const cmd = BACKENDS.claude("claude-opus-4-7");
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).toContain("claude-opus-4-7");
    expect(cmd).toContain("-p -- \"$AGENT_PROMPT\"");
  });

  it("claude omits --model when not provided", () => {
    const cmd = BACKENDS.claude();
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("-p -- \"$AGENT_PROMPT\"");
  });
});

describe("BACKENDS", () => {
  it("exports all three backends", () => {
    expect(Object.keys(BACKENDS).sort()).toEqual(["claude", "codex", "opencode"]);
  });

  it("codex includes model when provided", () => {
    const cmd = BACKENDS.codex("gpt-4o");
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
    expect(cmd).toContain("--model gpt-4o");
  });

  it("codex omits --model when not provided", () => {
    const cmd = BACKENDS.codex();
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
    expect(cmd).not.toContain("--model");
  });

  it("opencode includes model when provided", () => {
    const cmd = BACKENDS.opencode("claude-sonnet-4-6");
    expect(cmd).toContain("opencode run");
    expect(cmd).toContain("claude-sonnet-4-6");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
  });

  it("opencode omits --model when not provided", () => {
    const cmd = BACKENDS.opencode();
    expect(cmd).toContain("opencode run");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("-- \"$AGENT_PROMPT\"");
  });

  it("claude includes model when provided", () => {
    const cmd = BACKENDS.claude("claude-opus-4-7");
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).toContain("claude-opus-4-7");
    expect(cmd).toContain("-p -- \"$AGENT_PROMPT\"");
  });

  it("claude omits --model when not provided", () => {
    const cmd = BACKENDS.claude();
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("-p -- \"$AGENT_PROMPT\"");
  });
});
