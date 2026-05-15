import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { IssueRef } from "../types.js";

export interface PullRequestRef {
  number: number;
  url: string;
}

async function resolveBaseBranch(client: Octokit, config: AppConfig): Promise<string> {
  try {
    await client.repos.getBranch({
      owner: config.githubOwner,
      repo: config.githubRepo,
      branch: config.baseBranch
    });
    return config.baseBranch;
  } catch {
    const repo = await client.repos.get({
      owner: config.githubOwner,
      repo: config.githubRepo
    });
    return repo.data.default_branch;
  }
}

export async function findOpenPullRequest(
  client: Octokit,
  config: AppConfig,
  headBranch: string
): Promise<PullRequestRef | null> {
  const baseBranch = await resolveBaseBranch(client, config);
  const response = await client.pulls.list({
    owner: config.githubOwner,
    repo: config.githubRepo,
    state: "open",
    head: `${config.githubOwner}:${headBranch}`,
    base: baseBranch,
    per_page: 10
  });

  const pull = response.data[0];
  if (!pull) {
    return null;
  }

  return {
    number: pull.number,
    url: pull.html_url
  };
}

export async function ensurePullRequest(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef,
  headBranch: string,
  body?: string
): Promise<PullRequestRef> {
  const baseBranch = await resolveBaseBranch(client, config);
  const existing = await findOpenPullRequest(client, config, headBranch);
  if (existing) {
    return existing;
  }

  const created = await client.pulls.create({
    owner: config.githubOwner,
    repo: config.githubRepo,
    title: `Issue #${issue.number}: ${issue.title}`,
    head: headBranch,
    base: baseBranch,
    body: body?.trim() ? `${body.trim()}\n\nCloses #${issue.number}` : `Closes #${issue.number}`
  });

  return {
    number: created.data.number,
    url: created.data.html_url
  };
}

export async function mergePullRequest(client: Octokit, config: AppConfig, prNumber: number): Promise<void> {
  await client.pulls.merge({
    owner: config.githubOwner,
    repo: config.githubRepo,
    pull_number: prNumber,
    merge_method: "squash"
  });
}

/** Find a merged (closed + merged_at) PR for the given head branch. */
export async function findMergedPullRequest(
  client: Octokit,
  config: AppConfig,
  headBranch: string
): Promise<PullRequestRef | null> {
  const response = await client.pulls.list({
    owner: config.githubOwner,
    repo: config.githubRepo,
    state: "closed",
    head: `${config.githubOwner}:${headBranch}`,
    per_page: 10,
  });
  const merged = response.data.find((pr) => pr.merged_at != null);
  if (!merged) return null;
  return { number: merged.number, url: merged.html_url };
}
