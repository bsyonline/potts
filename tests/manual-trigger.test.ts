import { afterEach, describe, expect, it, vi } from "vitest";
import { CoordinatorManager } from "../src/coordinator-manager.js";

vi.mock("../src/coordinator.js", () => ({
  Coordinator: vi.fn().mockImplementation(() => ({
    tick: vi.fn().mockResolvedValue(undefined),
    tickForIssue: vi.fn().mockResolvedValue(undefined),
    abortRunningAgent: vi.fn(),
    hasRunningAgent: vi.fn().mockReturnValue(false),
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
  maxReviewFixLoops: 3,
  skillsDir: "/tmp/test-skills",
  devCommand: "echo dev",
  reviewCommand: "echo review",
  fixCommand: "echo fix",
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
    expect(mockCoordinator.tickForIssue).toHaveBeenCalledWith(42, undefined);
  });

  it("forwards manual override options to coordinator.tickForIssue", async () => {
    const { Coordinator } = await import("../src/coordinator.js");
    const manager = new CoordinatorManager([testConfig]);
    await manager.triggerManualStep("test-project", 7, { skillPath: "/tmp/skill.md" });
    const mockCoordinator = vi.mocked(Coordinator).mock.results[0].value as { tickForIssue: ReturnType<typeof vi.fn> };
    expect(mockCoordinator.tickForIssue).toHaveBeenCalledWith(7, { skillPath: "/tmp/skill.md" });
  });
});
