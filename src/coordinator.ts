import type { AppConfig } from "./config.js";
import type { CoordinatorEvent } from "./coordinator-manager.js";
import { checkoutBaseBranch, commitAllChanges, ensureBranch, isBranchAheadOfBase, issueBranchName, pushBranch } from "./git/workflow.js";
import { createGitHubClient } from "./github/client.js";
import type { Octokit } from "@octokit/rest";
import {
  addIssueComment,
  buildBlockedFailureSummary,
  buildRetrySummary,
  buildStageSummary,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
import { findActiveIssue, listOpenIssues, pickNextTodoIssue, setPipelineStage } from "./github/issues.js";
import { ensurePullRequest, findMergedPullRequest, findOpenPullRequest, mergePullRequest } from "./github/pulls.js";
import { readPipelineStage } from "./github/labels.js";
import { fixLevel, reviewLevel, roleForStage, selfFixLevel, transition } from "./pipeline/state-machine.js";
import { runAgent } from "./runner/agent-runner.js";
import { buildPrompt } from "./runner/prompts.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";
import { TaskStore } from "./storage/task-store.js";
import type { AgentStore } from "./storage/agent-store.js";

function isFixingStage(stage: PipelineStage): boolean {
  return fixLevel(stage) !== null || selfFixLevel(stage) !== null;
}

function pairedFixingStage(stage: PipelineStage): PipelineStage | null {
  const rl = reviewLevel(stage);
  if (rl !== null) return `fix_${rl}` as PipelineStage;
  return null;
}

export class Coordinator {
  private readonly taskStore: TaskStore;

  constructor(
    private readonly config: AppConfig,
    private readonly agentStore?: AgentStore,
    private readonly onEvent?: (event: CoordinatorEvent) => void
  ) {
    this.taskStore = new TaskStore(config.coordinatorDbPath);
  }

  async tick(): Promise<void> {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const activeIssue = findActiveIssue(issues);

    console.log("tick", {
      openIssues: issues.length,
      activeIssue: activeIssue?.number ?? null
    });

    if (!activeIssue) {
      const nextIssue = pickNextTodoIssue(issues);
      if (!nextIssue) {
        console.log("tick: no todo issues available");
        return;
      }

      console.log("tick: selecting next issue", {
        issueNumber: nextIssue.number,
        title: nextIssue.title,
        labels: nextIssue.labels
      });

      checkoutBaseBranch(this.config);
      const branch = issueBranchName(nextIssue);
      ensureBranch(this.config, branch);

      await setPipelineStage(client, this.config, nextIssue, "dev");
      await addIssueComment(
        client,
        this.config,
        nextIssue,
        [
          "Status update: dev",
          "",
          "Coordinator selected this issue as the next pipeline item.",
          `Working branch: ${branch}`
        ].join("\n")
      );
      console.log("tick: moved issue to dev", { issueNumber: nextIssue.number });
      return;
    }

    await this.runActiveIssue(client, activeIssue);
  }

  private async runActiveIssue(client: Octokit, activeIssue: any): Promise<void> {
    const stage = readPipelineStage(activeIssue.labels) as PipelineStage | null;
    if (!stage) return;

    const role = roleForStage(stage);
    if (!role) {
      console.log("runActiveIssue: active issue has no runnable role", { issueNumber: activeIssue.number, stage });
      return;
    }

    console.log("runActiveIssue: running agent", { issueNumber: activeIssue.number, stage, role });

    const branch = issueBranchName(activeIssue);
    ensureBranch(this.config, branch);

    // Guard: if a merged PR already exists for this branch AND the branch has
    // commits ahead of base, the work is done — auto-advance to 'done'.
    // Skip the guard when the branch is freshly created (no commits yet) to avoid
    // falsely resolving issues against stale PRs from a previous run.
    try {
      const baseBranch = this.config.baseBranch ?? "main";
      const branchHasWork = isBranchAheadOfBase(this.config, branch, baseBranch);
      if (branchHasWork) {
        const mergedPr = await findMergedPullRequest(client, this.config, branch);
        if (mergedPr) {
          console.log("runActiveIssue: branch already merged, auto-advancing to done", {
            issueNumber: activeIssue.number,
            branch,
            prNumber: mergedPr.number,
          });
          await addIssueComment(
            client, this.config, activeIssue,
            `Auto-resolved: PR #${mergedPr.number} was already merged into \`${this.config.baseBranch}\`. Marking as done.`
          );
          await setPipelineStage(client, this.config, activeIssue, "done");
          checkoutBaseBranch(this.config);
          this.onEvent?.({ type: "stage-changed", issueNumber: activeIssue.number, from: stage, to: "done", summary: `PR #${mergedPr.number} already merged` });
          return;
        }
      }
    } catch {
      // Non-fatal: if the check fails, continue with normal processing
    }

    // Build extra context: PR link + review summary for fix and self_fix stages
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    if (role === "fixer" || selfFixLevel(stage) !== null) {
      const comments = await listIssueComments(client, this.config, activeIssue);
      const latestReviewSummary = findLatestReviewSummary(comments);
      if (latestReviewSummary) {
        extraContext = [extraContext, "", `Latest review summary:\n${latestReviewSummary}`]
          .filter(Boolean)
          .join("\n");
      }
    }

    // For review stages, pre-compute how many fix loops have already completed
    const fixStage = pairedFixingStage(stage);
    const fixingLoopCount = fixStage
      ? this.taskStore.completedFixLoops(activeIssue.number, fixStage)
      : 0;

    const attempt = this.taskStore.nextAttempt(activeIssue.number, stage, role);
    const task = this.taskStore.createRunningTask(activeIssue.number, stage, role, attempt);
    const agent = this.agentStore?.resolveAgent(activeIssue.number, stage, role) ?? undefined;
    const prompt = buildPrompt(role, stage, activeIssue, extraContext);

    let signal;
    try {
      const output = await runAgent(this.config, stage, prompt, agent);
      signal = parseSignal(output);

      if (signal.type === "BLOCKED") {
        this.taskStore.markBlocked(task.id, signal, stage);
      } else if (signal.type === "FAILED") {
        this.taskStore.markFailed(task.id, signal.summary);
      } else {
        if (stage === "dev" || isFixingStage(stage)) {
          const commitMessage =
            stage === "dev"
              ? `feat(issue-${activeIssue.number}): ${activeIssue.title}`
              : `fix(issue-${activeIssue.number}): address review feedback`;

          commitAllChanges(this.config, commitMessage);
          pushBranch(this.config, branch);
          await ensurePullRequest(client, this.config, activeIssue, branch);
        }

        const next = transition(
          stage,
          signal,
          this.config.reviewLayers,
          fixingLoopCount,
          this.config.maxReviewFixLoops
        );

        if (next.nextStage === "done" && (signal.outcome === "approved" || selfFixLevel(stage) !== null)) {
          const prRef = await ensurePullRequest(client, this.config, activeIssue, branch);
          await mergePullRequest(client, this.config, prRef.number);
          checkoutBaseBranch(this.config);
        }

        this.taskStore.markSucceeded(task.id, signal);

        console.log("runActiveIssue: received signal", {
          issueNumber: activeIssue.number,
          stage,
          role,
          signalType: signal.type,
          outcome: signal.outcome ?? null,
          nextStage: next.nextStage
        });

        await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
        await setPipelineStage(client, this.config, activeIssue, next.nextStage);
        this.onEvent?.({ type: 'stage-changed', issueNumber: activeIssue.number, from: stage, to: next.nextStage, summary: signal.summary });
        console.log("runActiveIssue: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
        return;
      }
    } catch (error) {
      const errorSummary = error instanceof Error ? error.message : String(error);
      this.taskStore.markFailed(task.id, errorSummary);

      if (stage === "verify" && /not mergeable/i.test(errorSummary)) {
        signal = {
          type: "VERIFY_COMPLETE" as const,
          outcome: "fail" as const,
          summary: `PR merge failed because it is not mergeable. Resolve branch conflicts and re-run verification. ${errorSummary}`
        };
      } else {
        if (attempt < this.config.agentMaxRetries) {
          await addIssueComment(
            client,
            this.config,
            activeIssue,
            buildRetrySummary(role, stage, attempt, this.config.agentMaxRetries, errorSummary)
          );
          console.log("runActiveIssue: retry scheduled", {
            issueNumber: activeIssue.number,
            stage,
            role,
            attempts: attempt,
            maxRetries: this.config.agentMaxRetries
          });
          return;
        }

        signal = {
          type: "FAILED" as const,
          summary: `Stage failed after ${attempt} attempts. ${errorSummary}`
        };
        this.taskStore.markBlockedFromFailure(task.id, stage, errorSummary);
        await addIssueComment(
          client,
          this.config,
          activeIssue,
          buildBlockedFailureSummary(role, stage, attempt, this.config.agentMaxRetries, errorSummary)
        );
      }
    }

    const next = transition(
      stage,
      signal,
      this.config.reviewLayers,
      fixingLoopCount,
      this.config.maxReviewFixLoops
    );

    console.log("runActiveIssue: received signal", {
      issueNumber: activeIssue.number,
      stage,
      role,
      signalType: signal.type,
      outcome: signal.outcome ?? null,
      nextStage: next.nextStage
    });

    if (signal.type !== "FAILED") {
      await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
    }
    await setPipelineStage(client, this.config, activeIssue, next.nextStage);
    this.onEvent?.({ type: 'stage-changed', issueNumber: activeIssue.number, from: stage, to: next.nextStage, summary: signal.summary });
    console.log("runActiveIssue: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
  }

  async tickForIssue(issueNumber: number): Promise<void> {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const issue = issues.find((i) => i.number === issueNumber);
    if (!issue) throw new Error(`Issue #${issueNumber} not found among open issues`);

    const stage = readPipelineStage(issue.labels);

    if (!stage || stage === "todo") {
      console.log("tickForIssue: starting dev stage", { issueNumber });
      checkoutBaseBranch(this.config);
      const branch = issueBranchName(issue);
      ensureBranch(this.config, branch);
      await setPipelineStage(client, this.config, issue, "dev");
      await addIssueComment(
        client,
        this.config,
        issue,
        [
          "Status update: dev",
          "",
          "Manually triggered dev stage.",
          `Working branch: ${branch}`,
        ].join("\n")
      );
      this.onEvent?.({ type: "stage-changed", issueNumber, from: stage ?? "todo", to: "dev" });
      return;
    }

    if (stage === "done" || stage === "blocked") {
      throw new Error(`Issue #${issueNumber} is in stage '${stage}' and cannot be triggered`);
    }

    await this.runActiveIssue(client, issue);
  }
}
