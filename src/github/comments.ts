import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { AgentRole, AgentSignal, IssueRef, PipelineStage } from "../types.js";

export function buildStageSummary(role: AgentRole, stage: PipelineStage, signal: AgentSignal): string {
  return [
    `Status update: ${stage}`,
    "",
    `Role: ${role}`,
    `Signal: ${signal.type}`,
    `Summary: ${signal.summary}`,
    signal.outcome ? `Outcome: ${signal.outcome}` : null,
    signal.detailsUrl ? `Details: ${signal.detailsUrl}` : null
  ]
    .filter(Boolean)
    .join("\n");
}

export async function addIssueComment(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef,
  body: string
): Promise<void> {
  await client.issues.createComment({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    body
  });
}

export async function listIssueComments(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef
): Promise<string[]> {
  const response = await client.issues.listComments({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    per_page: 100
  });

  return response.data.map((comment) => comment.body ?? "").filter(Boolean);
}

function isReviewComment(body: string): boolean {
  return /Status update: review/.test(body) && body.includes("Signal: REVIEW_COMPLETE");
}

export function findLatestReviewSummary(comments: string[]): string | null {
  for (const body of [...comments].reverse()) {
    if (isReviewComment(body)) return body;
  }
  return null;
}

export function findAllReviewSummaries(comments: string[]): string[] {
  return comments.filter(isReviewComment);
}

export function buildRetrySummary(
  role: AgentRole,
  stage: PipelineStage,
  attempt: number,
  maxRetries: number,
  errorSummary: string
): string {
  return [
    `Status update: ${stage}`,
    "",
    `Role: ${role}`,
    "Signal: RETRYING",
    `Summary: Attempt ${attempt} of ${maxRetries} failed. ${errorSummary}`,
    "Coordinator will retry this stage automatically."
  ].join("\n");
}

export function buildBlockedFailureSummary(
  role: AgentRole,
  stage: PipelineStage,
  attempt: number,
  maxRetries: number,
  errorSummary: string
): string {
  return [
    `Status update: blocked`,
    "",
    `Role: ${role}`,
    "Signal: BLOCKED",
    `Summary: Stage ${stage} failed after ${attempt} of ${maxRetries} attempts. ${errorSummary}`,
    "Manual intervention required."
  ].join("\n");
}
