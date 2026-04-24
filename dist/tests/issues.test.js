import { describe, expect, it } from "vitest";
import { findActiveIssue, pickNextTodoIssue } from "../src/github/issues.js";
describe("issue queue rules", () => {
    it("picks the highest priority todo, then oldest", () => {
        const chosen = pickNextTodoIssue([
            { number: 3, title: "third", labels: ["pipeline:todo", "priority:low"], createdAt: "2026-04-23T10:00:00Z", htmlUrl: "" },
            { number: 2, title: "second", labels: ["pipeline:todo", "priority:high"], createdAt: "2026-04-23T09:00:00Z", htmlUrl: "" },
            { number: 1, title: "first", labels: ["pipeline:todo", "priority:high"], createdAt: "2026-04-23T08:00:00Z", htmlUrl: "" }
        ]);
        expect(chosen?.number).toBe(1);
    });
    it("finds the single active issue", () => {
        const active = findActiveIssue([
            { number: 1, title: "todo", labels: ["pipeline:todo"], createdAt: "2026-04-23T08:00:00Z", htmlUrl: "" },
            { number: 2, title: "active", labels: ["pipeline:in_dev"], createdAt: "2026-04-23T08:00:00Z", htmlUrl: "" }
        ]);
        expect(active?.number).toBe(2);
    });
});
