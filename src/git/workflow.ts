import { spawnSync } from "node:child_process";
import type { AppConfig } from "../config.js";
import type { IssueRef } from "../types.js";

function runGit(config: AppConfig, args: string[]): string {
  const result = spawnSync("git", args, {
    cwd: config.workspacePath,
    encoding: "utf8"
  });

  if (result.status === 0) {
    return (result.stdout ?? "").trim();
  }

  const stderr = (result.stderr ?? "").trim();
  const stdout = (result.stdout ?? "").trim();
  throw new Error(`git ${args.join(" ")} failed: ${stderr || stdout || "unknown error"}`);
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function branchExists(config: AppConfig, branch: string): boolean {
  return (
    spawnSync("git", ["show-ref", "--verify", `refs/heads/${branch}`], {
      cwd: config.workspacePath,
      stdio: "ignore"
    }).status === 0
  );
}

function remoteBranchExists(config: AppConfig, branch: string): boolean {
  return (
    spawnSync("git", ["ls-remote", "--exit-code", "--heads", config.gitRemote, branch], {
      cwd: config.workspacePath,
      stdio: "ignore"
    }).status === 0
  );
}

function remoteHeadBranch(config: AppConfig): string | null {
  const output = runGit(config, ["symbolic-ref", "--short", `refs/remotes/${config.gitRemote}/HEAD`]);
  if (!output) {
    return null;
  }

  const parts = output.split("/");
  return parts[parts.length - 1] || null;
}

export function resolveBaseBranch(config: AppConfig): string {
  if (branchExists(config, config.baseBranch)) {
    return config.baseBranch;
  }

  try {
    const current = runGit(config, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (current) {
      return current;
    }
  } catch {
    // ignore and continue fallback chain
  }

  try {
    const remoteHead = remoteHeadBranch(config);
    if (remoteHead) {
      return remoteHead;
    }
  } catch {
    // ignore and continue fallback chain
  }

  try {
    const branches = runGit(config, ["for-each-ref", "--format=%(refname:short)", "refs/heads"])
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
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

export function ensureBranch(config: AppConfig, branch: string): void {
  let current = "";
  try {
    current = runGit(config, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  } catch {
    current = "";
  }

  if (current === branch) {
    return;
  }

  const exists = spawnSync("git", ["rev-parse", "--verify", branch], {
    cwd: config.workspacePath,
    stdio: "ignore"
  }).status === 0;

  if (exists) {
    runGit(config, ["checkout", branch]);
    return;
  }

  const baseBranch = resolveBaseBranch(config);
  if (remoteBranchExists(config, baseBranch)) {
    runGit(config, ["fetch", config.gitRemote, baseBranch]);
    if (!branchExists(config, baseBranch)) {
      runGit(config, ["checkout", "-b", baseBranch, `${config.gitRemote}/${baseBranch}`]);
    } else {
      runGit(config, ["checkout", baseBranch]);
      runGit(config, ["merge", "--ff-only", `${config.gitRemote}/${baseBranch}`]);
    }
  } else if (branchExists(config, baseBranch)) {
    runGit(config, ["checkout", baseBranch]);
  }

  runGit(config, ["checkout", "-b", branch]);
}

/** Returns true if `branch` has at least one commit not in `baseBranch`. */
export function isBranchAheadOfBase(config: AppConfig, branch: string, baseBranch: string): boolean {
  try {
    const result = spawnSync("git", ["rev-list", "--count", `${baseBranch}..${branch}`], {
      cwd: config.workspacePath,
      encoding: "utf8"
    });
    if (result.status !== 0) return false;
    return parseInt((result.stdout ?? "").trim(), 10) > 0;
  } catch {
    return false;
  }
}

export function checkoutBaseBranch(config: AppConfig): void {
  const baseBranch = resolveBaseBranch(config);
  if (remoteBranchExists(config, baseBranch)) {
    runGit(config, ["fetch", config.gitRemote, baseBranch]);
    if (!branchExists(config, baseBranch)) {
      runGit(config, ["checkout", "-b", baseBranch, `${config.gitRemote}/${baseBranch}`]);
      return;
    }
    runGit(config, ["checkout", baseBranch]);
    runGit(config, ["merge", "--ff-only", `${config.gitRemote}/${baseBranch}`]);
    return;
  }

  runGit(config, ["checkout", baseBranch]);
}

export function commitAllChanges(config: AppConfig, message: string): boolean {
  const status = runGit(config, ["status", "--porcelain"]);
  if (!status) {
    return false;
  }

  runGit(config, ["add", "-A"]);
  runGit(config, ["commit", "-m", message]);
  return true;
}

export function pushBranch(config: AppConfig, branch: string): void {
  runGit(config, ["push", "-u", config.gitRemote, branch]);
}
