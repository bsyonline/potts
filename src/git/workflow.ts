import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import type { AppConfig } from "../config.js";
import type { IssueRef } from "../types.js";

const execFileAsync = promisify(execFile);
const REQUIRED_PR_BODY_SECTIONS = ["What changed", "Why", "How verified", "Risks"] as const;

function resolveGitBinary(): string {
  const candidates = [
    process.env.POTTS_GIT_BIN,
    "/usr/bin/git",
    "/opt/homebrew/bin/git",
    "/usr/local/bin/git",
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return "git";
}

const GIT_BIN = resolveGitBinary();

export interface PrBodyValidationResult {
  ok: boolean;
  missing: string[];
}

async function runGit(config: AppConfig, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync(GIT_BIN, args, {
      cwd: config.workspacePath,
      encoding: "utf8"
    });
    return (stdout ?? "").trim();
  } catch (err: any) {
    const stderr = (err.stderr ?? "").trim();
    const stdout = (err.stdout ?? "").trim();
    const code = err?.code ?? "unknown";
    const signal = err?.signal ?? "none";
    const message = err?.message ?? "";
    throw new Error(
      `${GIT_BIN} ${args.join(" ")} failed (code=${code}, signal=${signal}): ` +
      `${stderr || stdout || message || "unknown error"}`
    );
  }
}

const UNTRACKED_OVERWRITE_MARKER = "The following untracked working tree files would be overwritten by merge:";

export function parseUntrackedOverwritePaths(errorMessage: string): string[] {
  const markerIndex = errorMessage.indexOf(UNTRACKED_OVERWRITE_MARKER);
  if (markerIndex < 0) {
    return [];
  }

  const afterMarker = errorMessage.slice(markerIndex + UNTRACKED_OVERWRITE_MARKER.length);
  const lines = afterMarker.split(/\r?\n/);
  const paths: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith("Please move or remove")) {
      break;
    }
    if (trimmed === "Aborting") {
      break;
    }
    paths.push(trimmed);
  }

  return paths;
}

async function removeRepoRelativePath(config: AppConfig, repoRelativePath: string): Promise<void> {
  const absolute = resolve(config.workspacePath, repoRelativePath);
  const rel = relative(config.workspacePath, absolute);
  if (!rel || rel.startsWith("..") || rel === ".") {
    return;
  }
  await rm(absolute, { force: true, recursive: true });
}

async function mergeRemoteBaseWithRecovery(config: AppConfig, baseBranch: string): Promise<void> {
  try {
    await runGit(config, ["merge", "--ff-only", `${config.gitRemote}/${baseBranch}`]);
  } catch (err: any) {
    const message = String(err?.message ?? "");
    const conflictingPaths = parseUntrackedOverwritePaths(message);
    if (conflictingPaths.length === 0) {
      throw err;
    }

    for (const path of conflictingPaths) {
      await removeRepoRelativePath(config, path);
    }

    await runGit(config, ["merge", "--ff-only", `${config.gitRemote}/${baseBranch}`]);
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

async function branchExists(config: AppConfig, branch: string): Promise<boolean> {
  try {
    await execFileAsync(GIT_BIN, ["show-ref", "--verify", `refs/heads/${branch}`], {
      cwd: config.workspacePath
    });
    return true;
  } catch {
    return false;
  }
}

async function remoteBranchExists(config: AppConfig, branch: string): Promise<boolean> {
  try {
    await execFileAsync(GIT_BIN, ["ls-remote", "--exit-code", "--heads", config.gitRemote, branch], {
      cwd: config.workspacePath
    });
    return true;
  } catch {
    return false;
  }
}

async function remoteHeadBranch(config: AppConfig): Promise<string | null> {
  try {
    const output = await runGit(config, ["symbolic-ref", "--short", `refs/remotes/${config.gitRemote}/HEAD`]);
    if (!output) return null;
    const parts = output.split("/");
    return parts[parts.length - 1] || null;
  } catch {
    return null;
  }
}

export async function resolveBaseBranch(config: AppConfig): Promise<string> {
  if (await branchExists(config, config.baseBranch)) {
    return config.baseBranch;
  }

  try {
    const current = await runGit(config, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (current) {
      return current;
    }
  } catch {
    // ignore and continue fallback chain
  }

  try {
    const remoteHead = await remoteHeadBranch(config);
    if (remoteHead) {
      return remoteHead;
    }
  } catch {
    // ignore and continue fallback chain
  }

  try {
    const output = await runGit(config, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
    const branches = output.split("\n").map((line) => line.trim()).filter(Boolean);
    if (branches.length > 0) {
      return branches[0]!;
    }
  } catch {
    // ignore and continue fallback chain
  }

  return config.baseBranch;
}

export function issueBranchName(issue: IssueRef): string {
  const titleSlug = slugify(issue.title) || "work";
  return `issue-${issue.number}-${titleSlug}`;
}

export async function ensureBranch(config: AppConfig, branch: string): Promise<void> {
  let current = "";
  try {
    current = await runGit(config, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  } catch {
    current = "";
  }

  if (current === branch) {
    return;
  }

  let exists = false;
  try {
    await execFileAsync(GIT_BIN, ["rev-parse", "--verify", branch], { cwd: config.workspacePath });
    exists = true;
  } catch {
    exists = false;
  }

  if (exists) {
    await runGit(config, ["checkout", branch]);
    return;
  }

  const baseBranch = await resolveBaseBranch(config);
  if (await remoteBranchExists(config, baseBranch)) {
    await runGit(config, ["fetch", config.gitRemote, baseBranch]);
    // Create issue branch directly from remote base to avoid checkouting local base branch.
    await runGit(config, ["checkout", "-b", branch, `${config.gitRemote}/${baseBranch}`]);
    return;
  } else if (await branchExists(config, baseBranch)) {
    // Fall back to local base only when remote base does not exist.
    await runGit(config, ["checkout", "-b", branch, baseBranch]);
    return;
  }
  await runGit(config, ["checkout", "-b", branch]);
}

/** Returns true if `branch` has at least one commit not in `baseBranch`. */
export async function isBranchAheadOfBase(config: AppConfig, branch: string, baseBranch: string): Promise<boolean> {
  try {
    const output = await runGit(config, ["rev-list", "--count", `${baseBranch}..${branch}`]);
    return parseInt(output, 10) > 0;
  } catch {
    return false;
  }
}

export async function checkoutBaseBranch(config: AppConfig): Promise<void> {
  const baseBranch = await resolveBaseBranch(config);
  if (await remoteBranchExists(config, baseBranch)) {
    await runGit(config, ["fetch", config.gitRemote, baseBranch]);
    if (!(await branchExists(config, baseBranch))) {
      await runGit(config, ["checkout", "-b", baseBranch, `${config.gitRemote}/${baseBranch}`]);
      return;
    }
    await runGit(config, ["checkout", baseBranch]);
    await mergeRemoteBaseWithRecovery(config, baseBranch);
    return;
  }

  await runGit(config, ["checkout", baseBranch]);
}

export async function commitAllChanges(config: AppConfig, message: string, body?: string): Promise<boolean> {
  const status = await runGit(config, ["status", "--porcelain"]);
  if (!status) {
    return false;
  }

  await runGit(config, ["add", "-A"]);
  const args = ["commit", "-m", message];
  if (body?.trim()) {
    args.push("-m", body);
  }
  await runGit(config, args);
  return true;
}

export function validatePrBodySections(body: string): PrBodyValidationResult {
  const missing = REQUIRED_PR_BODY_SECTIONS.filter((section) => {
    const pattern = new RegExp(`^#{0,6}\\s*${section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im");
    return !pattern.test(body);
  });

  return { ok: missing.length === 0, missing };
}

export async function getHeadCommitMessage(config: AppConfig): Promise<string> {
  return runGit(config, ["log", "-1", "--pretty=%B"]);
}

export async function pushBranch(config: AppConfig, branch: string): Promise<void> {
  await runGit(config, ["push", "-u", config.gitRemote, branch]);
}
