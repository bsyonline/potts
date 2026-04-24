import { describe, expect, it } from "vitest";
import { issueBranchName } from "../src/git/workflow.js";
describe("issueBranchName", () => {
    it("builds a deterministic issue branch name", () => {
        const branch = issueBranchName({
            number: 42,
            title: "Add /hello endpoint MVP!",
            labels: [],
            createdAt: "2026-04-24T00:00:00Z",
            htmlUrl: "https://example.test/issues/42"
        });
        expect(branch).toBe("issue-42-add-hello-endpoint-mvp");
    });
});
