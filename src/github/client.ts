import { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";

export function createGitHubClient(config: AppConfig): Octokit {
  return new Octokit({ auth: config.githubToken });
}
