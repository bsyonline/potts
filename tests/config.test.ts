import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("loads required values and default poll interval", () => {
    process.env.GITHUB_TOKEN = "token";
    process.env.GITHUB_OWNER = "owner";
    process.env.GITHUB_REPO = "repo";
    process.env.WORKSPACE_PATH = "/tmp/workspace";
    process.env.DEV_COMMAND = "dev";
    process.env.REVIEW_COMMAND = "review";
    process.env.FIX_COMMAND = "fix";
    process.env.VERIFY_COMMAND = "verify";
    delete process.env.POLL_INTERVAL_MS;
    delete process.env.AGENT_TIMEOUT_MS;
    delete process.env.AGENT_IDLE_TIMEOUT_MS;
    delete process.env.AGENT_MAX_RETRIES;
    delete process.env.COORDINATOR_DB_PATH;
    delete process.env.BASE_BRANCH;
    delete process.env.GIT_REMOTE;

    const config = loadConfig();

    expect(config.githubToken).toBe("token");
    expect(config.baseBranch).toBe("main");
    expect(config.gitRemote).toBe("origin");
    expect(config.pollIntervalMs).toBe(5000);
    expect(config.agentTimeoutMs).toBe(0);
    expect(config.agentIdleTimeoutMs).toBe(300000);
    expect(config.agentMaxRetries).toBe(3);
    expect(config.coordinatorDbPath).toBe(".potts/coordinator.sqlite");
  });
});
