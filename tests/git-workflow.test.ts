import { describe, expect, it } from "vitest";
import { issueBranchName, parseUntrackedOverwritePaths, validatePrBodySections } from "../src/git/workflow.js";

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

describe("parseUntrackedOverwritePaths", () => {
  it("extracts conflicting untracked paths from merge stderr", () => {
    const message = [
      "git merge --ff-only origin/main failed: error: The following untracked working tree files would be overwritten by merge:",
      "        potts_spaces/app.py",
      "        tests/test_hello_smoke.py",
      "Please move or remove them before you merge.",
      "Aborting"
    ].join("\n");

    expect(parseUntrackedOverwritePaths(message)).toEqual([
      "potts_spaces/app.py",
      "tests/test_hello_smoke.py"
    ]);
  });

  it("returns empty list when error is unrelated", () => {
    expect(parseUntrackedOverwritePaths("fatal: Not a git repository")).toEqual([]);
  });
});

describe("validatePrBodySections", () => {
  it("accepts all required PR body headings", () => {
    const result = validatePrBodySections([
      "What changed",
      "- Added endpoint",
      "",
      "Why",
      "- Required by issue",
      "",
      "How verified",
      "- npm test",
      "",
      "Risks",
      "- Low",
    ].join("\n"));

    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it("reports missing required PR body headings", () => {
    const result = validatePrBodySections("What changed\n- Added endpoint\n\nHow verified\n- npm test");

    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(["Why", "Risks"]);
  });
});
