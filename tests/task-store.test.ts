import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TaskStore } from "../src/storage/task-store.js";

describe("TaskStore", () => {
  it("increments retry attempts after failures and resets after success", () => {
    const root = mkdtempSync(join(tmpdir(), "potts-task-store-"));
    const store = new TaskStore(join(root, "coordinator.sqlite"));

    const firstAttempt = store.nextAttempt(1, "fix", "fixer");
    expect(firstAttempt).toBe(1);

    const firstTask = store.createRunningTask(1, "fix", "fixer", firstAttempt);
    store.markFailed(firstTask.id, "timeout");
    expect(store.nextAttempt(1, "fix", "fixer")).toBe(2);

    const secondTask = store.createRunningTask(1, "fix", "fixer", 2);
    store.markSucceeded(secondTask.id, { type: "FIX_COMPLETE", summary: "fixed" });
    expect(store.nextAttempt(1, "fix", "fixer")).toBe(1);
  });

  it("resets retry attempts after blocked", () => {
    const root = mkdtempSync(join(tmpdir(), "potts-task-store-"));
    const store = new TaskStore(join(root, "coordinator.sqlite"));

    const task = store.createRunningTask(2, "dev", "developer", 1);
    store.markBlocked(
      task.id,
      { type: "BLOCKED", summary: "waiting for dependency" },
      "dev"
    );

    expect(store.nextAttempt(2, "dev", "developer")).toBe(1);
  });

  it("completedFixLoops returns 0 when no tasks exist", () => {
    const store = new TaskStore(":memory:");
    expect(store.completedFixLoops(1, "fix")).toBe(0);
  });

  it("completedFixLoops counts only succeeded tasks for the given stage", () => {
    const store = new TaskStore(":memory:");

    // Two succeeded fix runs
    const t1 = store.createRunningTask(1, "fix", "fixer", 1);
    store.markSucceeded(t1.id, { type: "FIX_COMPLETE", summary: "fixed" });
    const t2 = store.createRunningTask(1, "fix", "fixer", 2);
    store.markSucceeded(t2.id, { type: "FIX_COMPLETE", summary: "fixed again" });

    // One failed fix run (should NOT count)
    const t3 = store.createRunningTask(1, "fix", "fixer", 3);
    store.markFailed(t3.id, "crash");

    // One succeeded dev run (different stage, should NOT count)
    const t4 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t4.id, { type: "DEV_COMPLETE", summary: "done" });

    expect(store.completedFixLoops(1, "fix")).toBe(2);
  });

  it("completedDevRetries returns 0 when dev has never succeeded", () => {
    const store = new TaskStore(":memory:");
    expect(store.completedDevRetries(99)).toBe(0);
  });

  it("completedDevRetries returns 0 after first dev success (initial run is not a retry)", () => {
    const store = new TaskStore(":memory:");
    const t = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t.id, { type: "DEV_COMPLETE", summary: "done" });
    expect(store.completedDevRetries(1)).toBe(0);
  });

  it("completedDevRetries returns 1 after two dev successes", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "first run" });
    const t2 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t2.id, { type: "DEV_COMPLETE", summary: "retry run" });
    expect(store.completedDevRetries(1)).toBe(1);
  });

  it("completedDevRetries does not count failed dev tasks", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "first" });
    const t2 = store.createRunningTask(1, "dev", "developer", 2);
    store.markFailed(t2.id, "crash");
    // Still only 1 succeed, so 0 retries
    expect(store.completedDevRetries(1)).toBe(0);
  });

  it("completedDevRetries is scoped to issue number", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "issue 1 first" });
    const t2 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t2.id, { type: "DEV_COMPLETE", summary: "issue 1 retry" });
    const t3 = store.createRunningTask(2, "dev", "developer", 1);
    store.markSucceeded(t3.id, { type: "DEV_COMPLETE", summary: "issue 2 first" });
    expect(store.completedDevRetries(1)).toBe(1);
    expect(store.completedDevRetries(2)).toBe(0);
  });
});
