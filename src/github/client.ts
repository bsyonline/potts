import { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";

export function createGitHubClient(config: AppConfig): Octokit {
  const token = process.env.GITHUB_TOKEN?.trim() || config.githubToken;
  return new Octokit({ auth: token });
}
