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
        store.markBlocked(task.id, { type: "BLOCKED", summary: "waiting for dependency" }, "in_dev");
        expect(store.nextAttempt(2, "in_dev", "dev")).toBe(1);
    });
});
