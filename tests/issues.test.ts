import { describe, expect, it, vi } from "vitest";
import { findActiveIssue, pickNextTodoIssue, setPipelineStage } from "../src/github/issues.js";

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

describe("setPipelineStage", () => {
  it("continues when createLabel is forbidden but target label already exists", async () => {
    const createLabel = vi.fn().mockRejectedValue({ status: 403 });
    const setLabels = vi.fn().mockResolvedValue({});
    const client = { issues: { createLabel, setLabels } } as any;

    const applied = await setPipelineStage(
      client,
      { githubOwner: "bsyonline", githubRepo: "potts-spaces" } as any,
      {
        number: 6,
        title: "example",
        labels: ["pipeline:todo", "enhancement"],
        createdAt: "2026-05-02T00:00:00Z",
        htmlUrl: "https://example.test/issues/6"
      },
      "dev"
    );

    expect(applied).toBe(true);
    expect(createLabel).toHaveBeenCalledTimes(1);
    expect(setLabels).toHaveBeenCalledWith(
      expect.objectContaining({
        issue_number: 6,
        labels: ["enhancement", "pipeline:dev"]
      })
    );
  });

  it("throws actionable error when token cannot create missing stage labels", async () => {
    const createLabel = vi.fn().mockRejectedValue({ status: 403 });
    const setLabels = vi.fn().mockRejectedValue({ status: 422 });
    const client = { issues: { createLabel, setLabels } } as any;

    await expect(
      setPipelineStage(
        client,
        { githubOwner: "bsyonline", githubRepo: "potts-spaces" } as any,
        {
          number: 7,
          title: "example",
          labels: ["pipeline:todo"],
          createdAt: "2026-05-02T00:00:00Z",
          htmlUrl: "https://example.test/issues/7"
        },
        "review"
      )
    ).rejects.toThrow("Create pipeline labels in the repository first");
  });

  it("returns false when token cannot modify issue labels", async () => {
    const createLabel = vi.fn().mockRejectedValue({ status: 403 });
    const setLabels = vi.fn().mockRejectedValue({ status: 403 });
    const client = { issues: { createLabel, setLabels } } as any;

    const applied = await setPipelineStage(
      client,
      { githubOwner: "bsyonline", githubRepo: "potts-spaces" } as any,
      {
        number: 9,
        title: "example",
        labels: ["pipeline:todo"],
        createdAt: "2026-05-02T00:00:00Z",
        htmlUrl: "https://example.test/issues/9"
      },
      "dev"
    );

    expect(applied).toBe(false);
  });
});
