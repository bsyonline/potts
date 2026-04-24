import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TaskStore } from "../src/storage/task-store.js";

describe("TaskStore", () => {
  it("increments retry attempts after failures and resets after success", () => {
    const root = mkdtempSync(join(tmpdir(), "potts-task-store-"));
    const store = new TaskStore(join(root, "coordinator.sqlite"));

    const firstAttempt = store.nextAttempt(1, "fixing_review", "fix");
    expect(firstAttempt).toBe(1);

    const firstTask = store.createRunningTask(1, "fixing_review", "fix", firstAttempt);
    store.markFailed(firstTask.id, "timeout");
    expect(store.nextAttempt(1, "fixing_review", "fix")).toBe(2);

    const secondTask = store.createRunningTask(1, "fixing_review", "fix", 2);
    store.markSucceeded(secondTask.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });
    expect(store.nextAttempt(1, "fixing_review", "fix")).toBe(1);
  });

  it("resets retry attempts after blocked", () => {
    const root = mkdtempSync(join(tmpdir(), "potts-task-store-"));
    const store = new TaskStore(join(root, "coordinator.sqlite"));

    const task = store.createRunningTask(2, "in_dev", "dev", 1);
    store.markBlocked(
      task.id,
      { type: "BLOCKED", summary: "waiting for dependency" },
      "in_dev"
    );

    expect(store.nextAttempt(2, "in_dev", "dev")).toBe(1);
  });

  it("completedFixLoops returns 0 when no tasks exist", () => {
    const store = new TaskStore(":memory:");
    expect(store.completedFixLoops(1, "fixing_1")).toBe(0);
  });

  it("completedFixLoops counts only succeeded tasks for the given stage", () => {
    const store = new TaskStore(":memory:");

    // Two succeeded fixing_1 runs
    const t1 = store.createRunningTask(1, "fixing_1", "fix", 1);
    store.markSucceeded(t1.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });
    const t2 = store.createRunningTask(1, "fixing_1", "fix", 2);
    store.markSucceeded(t2.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed again" });

    // One failed fixing_1 run (should NOT count)
    const t3 = store.createRunningTask(1, "fixing_1", "fix", 3);
    store.markFailed(t3.id, "crash");

    // One succeeded fixing_2 run (different stage, should NOT count)
    const t4 = store.createRunningTask(1, "fixing_2", "fix", 1);
    store.markSucceeded(t4.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });

    expect(store.completedFixLoops(1, "fixing_1")).toBe(2);
    expect(store.completedFixLoops(1, "fixing_2")).toBe(1);
  });
});
