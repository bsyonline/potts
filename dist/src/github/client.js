import { Octokit } from "@octokit/rest";
export function createGitHubClient(config) {
    return new Octokit({ auth: config.githubToken });
}
