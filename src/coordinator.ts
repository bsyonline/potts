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
  findAllReviewSummaries,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
import { findActiveIssue, listOpenIssues, pickNextTodoIssue, setPipelineStage } from "./github/issues.js";
import { ensurePullRequest, findMergedPullRequest, findOpenPullRequest, mergePullRequest } from "./github/pulls.js";
import { readPipelineStage } from "./github/labels.js";
import { roleForStage, transition } from "./pipeline/state-machine.js";
import { runAgent, runAgentAbortable, type AbortableAgentRun } from "./runner/agent-runner.js";
import { buildPrompt } from "./runner/prompts.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";
import { TaskStore } from "./storage/task-store.js";
import type { AgentStore } from "./storage/agent-store.js";

function isFixingStage(stage: PipelineStage): boolean {
  return stage === "fix";
}

interface RunningAgentProcess {
  issueNumber: number;
  abort: () => void;
}

interface ManualTriggerOptions {
  skillPath?: string;
}

const AGENT_ABORT_SENTINEL = "[potts:agent-aborted]";

export class Coordinator {
  private readonly taskStore: TaskStore;
  private runningAgent: RunningAgentProcess | null = null;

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

      await checkoutBaseBranch(this.config);
      const branch = issueBranchName(nextIssue);
      await ensureBranch(this.config, branch);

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

  private async runActiveIssue(client: Octokit, activeIssue: any, options?: ManualTriggerOptions): Promise<void> {
    const stage = readPipelineStage(activeIssue.labels) as PipelineStage | null;
    if (!stage) return;

    const role = roleForStage(stage);
    if (!role) {
      console.log("runActiveIssue: active issue has no runnable role", { issueNumber: activeIssue.number, stage });
      return;
    }

    console.log("runActiveIssue: running agent", { issueNumber: activeIssue.number, stage, role });

    const branch = issueBranchName(activeIssue);
    await ensureBranch(this.config, branch);

    // Guard: if a merged PR already exists for this branch AND the branch has
    // commits ahead of base, the work is done — auto-advance to 'done'.
    // Restrict this to review/fix stages so restart from dev doesn't jump
    // straight to done because of stale merged branch history.
    if (stage === "review" || stage === "fix") {
      try {
        const baseBranch = this.config.baseBranch ?? "main";
        const branchHasWork = await isBranchAheadOfBase(this.config, branch, baseBranch);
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
            await checkoutBaseBranch(this.config);
            this.onEvent?.({ type: "stage-changed", issueNumber: activeIssue.number, from: stage, to: "done", summary: `PR #${mergedPr.number} already merged` });
            return;
          }
        }
      } catch {
        // Non-fatal: if the check fails, continue with normal processing
      }
    }

    // Build extra context: PR link + review/fix history for relevant stages
    let comments: string[] = [];
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    const devRetryCount = this.taskStore.completedDevRetries(activeIssue.number);

    // Load comments for stages that need review history
    if (role === "fixer" || (stage === "dev" && devRetryCount > 0)) {
      comments = await listIssueComments(client, this.config, activeIssue);
    }

    if (role === "fixer") {
      const latestReviewSummary = findLatestReviewSummary(comments);
      if (latestReviewSummary) {
        extraContext = [extraContext, "", `Latest review summary:\n${latestReviewSummary}`]
          .filter(Boolean)
          .join("\n");
      }
    }

    if (stage === "dev" && devRetryCount > 0 && comments.length > 0) {
      const allReviews = findAllReviewSummaries(comments);
      if (allReviews.length > 0) {
        extraContext = [extraContext, `Review history:\n${allReviews.join("\n---\n")}`]
          .filter(Boolean)
          .join("\n\n");
      }
    }

    // Count fix loops completed for this issue (used by transition() for review stage)
    const fixingLoopCount = stage === "review"
      ? this.taskStore.completedFixLoops(activeIssue.number, "fix")
      : 0;

    const attempt = this.taskStore.nextAttempt(activeIssue.number, stage, role);
    const task = this.taskStore.createRunningTask(activeIssue.number, stage, role, attempt);
    const agent = this.agentStore?.resolveAgent(activeIssue.number, stage, role) ?? undefined;
    const stageDefaultSkill = agent ? this.agentStore?.getAgentStageDefaultSkill(agent.id, stage) : null;
    const prompt = buildPrompt(role, stage, activeIssue, extraContext);

    let signal;
    try {
      const onChunk = this.onEvent
        ? (chunk: string) => this.onEvent!({ type: "agent-output", issueNumber: activeIssue.number, chunk })
        : undefined;
      
      // Create abortable agent run and track it
      const agentRun = runAgentAbortable(this.config, stage, prompt, agent, onChunk, {
        manualOverrideSkill: options?.skillPath,
        stageDefaultSkill,
      });
      this.runningAgent = {
        issueNumber: activeIssue.number,
        abort: () => agentRun.abort()
      };
      
      try {
        const output = await agentRun.result;
        signal = parseSignal(output);
      } finally {
        // Clear the running agent reference
        if (this.runningAgent?.issueNumber === activeIssue.number) {
          this.runningAgent = null;
        }
      }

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

          await commitAllChanges(this.config, commitMessage);
          await pushBranch(this.config, branch);
          await ensurePullRequest(client, this.config, activeIssue, branch);
        }

        const next = transition(
          stage,
          signal,
          fixingLoopCount,
          devRetryCount,
          this.config.maxReviewFixLoops
        );

        if (next.nextStage === "done" && signal.outcome === "approved") {
          const prRef = await ensurePullRequest(client, this.config, activeIssue, branch);
          await mergePullRequest(client, this.config, prRef.number);
          await checkoutBaseBranch(this.config);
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

      // User-initiated abort: don't count toward the retry/blocked budget so
      // the user can stop and restart freely without locking the issue.
      if (errorSummary === "agent process aborted by user") {
        this.taskStore.markAborted(task.id, errorSummary);
        return;
      }

      this.taskStore.markFailed(task.id, errorSummary);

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

    const next = transition(
      stage,
      signal,
      fixingLoopCount,
      devRetryCount,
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

  async tickForIssue(issueNumber: number, options?: ManualTriggerOptions): Promise<void> {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const issue = issues.find((i) => i.number === issueNumber);
    if (!issue) throw new Error(`Issue #${issueNumber} not found among open issues`);

    const stage = readPipelineStage(issue.labels);

    if (!stage || stage === "todo") {
      console.log("tickForIssue: starting dev stage", { issueNumber });
      await checkoutBaseBranch(this.config);
      const branch = issueBranchName(issue);
      await ensureBranch(this.config, branch);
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
      const refreshedIssues = await listOpenIssues(client, this.config);
      const refreshedIssue = refreshedIssues.find((i) => i.number === issueNumber);
      if (!refreshedIssue) {
        throw new Error(`Issue #${issueNumber} disappeared after moving to dev stage`);
      }
      await this.runActiveIssue(client, refreshedIssue, options);
      return;
    }

    if (stage === "done" || stage === "blocked") {
      throw new Error(`Issue #${issueNumber} is in stage '${stage}' and cannot be triggered`);
    }

    await this.runActiveIssue(client, issue, options);
  }

  abortRunningAgent(): void {
    if (!this.runningAgent) return;
    console.log("aborting current agent", { issueNumber: this.runningAgent.issueNumber });
    this.onEvent?.({
      type: "agent-output",
      issueNumber: this.runningAgent.issueNumber,
      chunk: AGENT_ABORT_SENTINEL,
    });
    this.runningAgent.abort();
    this.runningAgent = null;
  }

  hasRunningAgent(): boolean {
    return this.runningAgent !== null;
  }

  abortAgent(issueNumber: number): void {
    if (this.runningAgent?.issueNumber !== issueNumber) return;
    this.abortRunningAgent();
  }
}
