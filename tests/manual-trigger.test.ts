import { afterEach, describe, expect, it, vi } from "vitest";
import { CoordinatorManager } from "../src/coordinator-manager.js";

vi.mock("../src/coordinator.js", () => ({
  Coordinator: vi.fn().mockImplementation(() => ({
    tick: vi.fn().mockResolvedValue(undefined),
    tickForIssue: vi.fn().mockResolvedValue(undefined),
  })),
}));

const testConfig = {
  id: "test-project",
  name: "Test Project",
  githubToken: "test-token",
  githubOwner: "owner",
  githubRepo: "repo",
  baseBranch: "main",
  gitRemote: "origin",
  pollIntervalMs: 999999,
  agentTimeoutMs: 0,
  agentIdleTimeoutMs: 300000,
  agentMaxRetries: 3,
  coordinatorDbPath: ":memory:",
  workspacePath: "/tmp/test",
  reviewLayers: 1,
  maxReviewFixLoops: 3,
  devCommand: "echo dev",
  reviewCommands: ["echo rev1", "echo rev2", "echo rev3"] as [string, string, string],
  fixCommands: ["echo fix1", "echo fix2", "echo fix3"] as [string, string, string],
  verifyCommand: "echo verify",
};

describe("CoordinatorManager.triggerManualStep", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("throws if the project id is unknown", async () => {
    const manager = new CoordinatorManager([testConfig]);
    await expect(manager.triggerManualStep("unknown-project", 1)).rejects.toThrow(
      "Project unknown-project not found"
    );
  });

  it("throws if the project is currently running", async () => {
    vi.useFakeTimers();
    const manager = new CoordinatorManager([testConfig]);
    manager.startProject("test-project");
    await expect(manager.triggerManualStep("test-project", 1)).rejects.toThrow(
      "Cannot trigger manual step while project is running"
    );
    manager.stopProject("test-project");
  });

  it("calls coordinator.tickForIssue with the issue number when project is stopped", async () => {
    const { Coordinator } = await import("../src/coordinator.js");
    const manager = new CoordinatorManager([testConfig]);
    await manager.triggerManualStep("test-project", 42);
    const mockCoordinator = vi.mocked(Coordinator).mock.results[0].value as { tickForIssue: ReturnType<typeof vi.fn> };
    expect(mockCoordinator.tickForIssue).toHaveBeenCalledWith(42);
  });
});
