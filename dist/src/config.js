import { z } from "zod";
const configSchema = z.object({
    githubToken: z.string().min(1),
    githubOwner: z.string().min(1),
    githubRepo: z.string().min(1),
    baseBranch: z.string().default("main"),
    gitRemote: z.string().default("origin"),
    pollIntervalMs: z.coerce.number().default(5000),
    agentTimeoutMs: z.coerce.number().default(0),
    agentIdleTimeoutMs: z.coerce.number().default(300000),
    agentMaxRetries: z.coerce.number().default(3),
    coordinatorDbPath: z.string().default(".potts/coordinator.sqlite"),
    workspacePath: z.string().min(1),
    devCommand: z.string().min(1),
    reviewCommand: z.string().min(1),
    fixCommand: z.string().min(1),
    verifyCommand: z.string().min(1)
});
export function loadConfig() {
    return configSchema.parse({
        githubToken: process.env.GITHUB_TOKEN,
        githubOwner: process.env.GITHUB_OWNER,
        githubRepo: process.env.GITHUB_REPO,
        baseBranch: process.env.BASE_BRANCH,
        gitRemote: process.env.GIT_REMOTE,
        pollIntervalMs: process.env.POLL_INTERVAL_MS,
        agentTimeoutMs: process.env.AGENT_TIMEOUT_MS,
        agentIdleTimeoutMs: process.env.AGENT_IDLE_TIMEOUT_MS,
        agentMaxRetries: process.env.AGENT_MAX_RETRIES,
        coordinatorDbPath: process.env.COORDINATOR_DB_PATH,
        workspacePath: process.env.WORKSPACE_PATH,
        devCommand: process.env.DEV_COMMAND,
        reviewCommand: process.env.REVIEW_COMMAND,
        fixCommand: process.env.FIX_COMMAND,
        verifyCommand: process.env.VERIFY_COMMAND
    });
}
