import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { IssueRef, PipelineStage } from "../types.js";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "./labels.js";

const pipelineLabelColors: Record<string, string> = {
  todo:          "d4c5f9",
  in_dev:        "0e8a16",
  review_1:      "fbca04",
  fixing_1:      "ff9500",
  self_fixing_1: "e6ac00",
  review_2:      "e4e669",
  fixing_2:      "ffa500",
  self_fixing_2: "cc8800",
  review_3:      "d93f0b",
  fixing_3:      "e11d48",
  self_fixing_3: "b91c1c",
  verifying:     "1d76db",
  blocked:       "b60205",
  done:          "5319e7"
};

export async function listOpenIssues(client: Octokit, config: AppConfig): Promise<IssueRef[]> {
  const response = await client.issues.listForRepo({
    owner: config.githubOwner,
    repo: config.githubRepo,
    state: "open",
    per_page: 100
  });

  return response.data
    .filter((issue) => issue.pull_request === undefined)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      labels: issue.labels
        .map((label) => (typeof label === "string" ? label : (label.name ?? "")))
        .filter(Boolean),
      createdAt: issue.created_at,
      htmlUrl: issue.html_url
    }));
}

export function pickNextTodoIssue(issues: IssueRef[]): IssueRef | null {
  const todos = issues
    .filter((issue) => readPipelineStage(issue.labels) === "todo")
    .sort((left, right) => {
      const priorityDelta = readPriorityRank(right.labels) - readPriorityRank(left.labels);
      if (priorityDelta !== 0) {
        return priorityDelta;
      }

      return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    });

  return todos[0] ?? null;
}

export function findActiveIssue(issues: IssueRef[]): IssueRef | null {
  return issues.find((issue) => {
    const stage = readPipelineStage(issue.labels);
    return stage !== null && stage !== "todo" && stage !== "blocked" && stage !== "done";
  }) ?? null;
}

export async function setPipelineStage(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef,
  stage: PipelineStage
): Promise<boolean> {
  const targetLabel = pipelineLabel(stage);
  let cannotCreateLabels = false;

  try {
    await client.issues.createLabel({
      owner: config.githubOwner,
      repo: config.githubRepo,
      name: targetLabel,
      color: pipelineLabelColors[stage],
      description: `Pipeline stage: ${stage}`
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 403 || status === 404) {
      // Fine-grained tokens may not be allowed to manage repository labels.
      cannotCreateLabels = true;
    } else if (status !== 422) {
      throw error;
    }
  }

  const labels = issue.labels.filter((label) => !label.startsWith("pipeline:"));
  labels.push(targetLabel);

  try {
    await client.issues.setLabels({
      owner: config.githubOwner,
      repo: config.githubRepo,
      issue_number: issue.number,
      labels
    });
    const verify = await client.issues.get({
      owner: config.githubOwner,
      repo: config.githubRepo,
      issue_number: issue.number,
    });
    const verifiedLabels = verify.data.labels
      .map((label) => (typeof label === "string" ? label : (label.name ?? "")))
      .filter(Boolean);
    const verifiedStage = readPipelineStage(verifiedLabels);
    if (verifiedStage !== stage) {
      console.error("[setPipelineStage] post-set verification mismatch", {
        owner: config.githubOwner,
        repo: config.githubRepo,
        issueNumber: issue.number,
        expectedStage: stage,
        targetLabel,
        requestedLabels: labels,
        verifiedLabels,
        verifiedStage,
      });
      return false;
    }
    return true;
  } catch (error) {
    const err = error as { status?: number; message?: string; response?: { data?: { message?: string } } };
    const status = err.status;
    const message = err.response?.data?.message ?? err.message ?? String(error);
    if (status === 403) {
      console.error("[setPipelineStage] setLabels forbidden", {
        owner: config.githubOwner,
        repo: config.githubRepo,
        issueNumber: issue.number,
        targetLabel,
        labels,
        status,
        message,
      });
      return false;
    }
    if (cannotCreateLabels && (status === 422 || status === 403 || status === 404)) {
      throw new Error(
        `Cannot set pipeline label ${targetLabel}: token cannot create labels and the label is missing. ` +
          `Create pipeline labels in the repository first (pipeline:todo/dev/review/fix/blocked/done).`
      );
    }
    console.error("[setPipelineStage] setLabels failed", {
      owner: config.githubOwner,
      repo: config.githubRepo,
      issueNumber: issue.number,
      targetLabel,
      labels,
      status,
      message,
    });
    throw error;
  }
}
