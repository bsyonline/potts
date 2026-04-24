import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { IssueRef, PipelineStage } from "../types.js";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "./labels.js";

const pipelineLabelColors: Record<PipelineStage, string> = {
  todo: "d4c5f9",
  in_dev: "0e8a16",
  in_review: "fbca04",
  fixing_review: "ff9500",
  verifying: "1d76db",
  blocked: "b60205",
  done: "5319e7"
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
): Promise<void> {
  const targetLabel = pipelineLabel(stage);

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
    if (status !== 422) {
      throw error;
    }
  }

  const labels = issue.labels.filter((label) => !label.startsWith("pipeline:"));
  labels.push(targetLabel);

  await client.issues.setLabels({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    labels
  });
}
