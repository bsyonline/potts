import type { AppConfig } from "./config.js";
import { checkoutBaseBranch, commitAllChanges, ensureBranch, issueBranchName, pushBranch } from "./git/workflow.js";
import { createGitHubClient } from "./github/client.js";
import {
  addIssueComment,
  buildBlockedFailureSummary,
  buildRetrySummary,
  buildStageSummary,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
import { findActiveIssue, listOpenIssues, pickNextTodoIssue, setPipelineStage } from "./github/issues.js";
import { ensurePullRequest, findOpenPullRequest, mergePullRequest } from "./github/pulls.js";
import { fixingLevel, reviewLevel, roleForStage, selfFixingLevel, transition } from "./pipeline/state-machine.js";
import { runAgent } from "./runner/agent-runner.js";
import { buildPrompt } from "./runner/prompts.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";
import { TaskStore } from "./storage/task-store.js";

function isFixingStage(stage: PipelineStage): boolean {
  return fixingLevel(stage) !== null || selfFixingLevel(stage) !== null;
}

function pairedFixingStage(stage: PipelineStage): PipelineStage | null {
  const rl = reviewLevel(stage);
  if (rl !== null) return `fixing_${rl}` as PipelineStage;
  return null;
}

export class Coordinator {
  private readonly taskStore: TaskStore;

  constructor(private readonly config: AppConfig) {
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

      await setPipelineStage(client, this.config, nextIssue, "in_dev");
      await addIssueComment(
        client,
        this.config,
        nextIssue,
        [
          "Status update: in_dev",
          "",
          "Coordinator selected this issue as the next pipeline item.",
          `Working branch: ${branch}`
        ].join("\n")
      );
      console.log("tick: moved issue to in_dev", { issueNumber: nextIssue.number });
      return;
    }

    const stage = activeIssue.labels
      .find((label) => label.startsWith("pipeline:"))
      ?.slice("pipeline:".length) as PipelineStage | undefined;
    if (!stage) return;

    const role = roleForStage(stage);
    if (!role) {
      console.log("tick: active issue has no runnable role", { issueNumber: activeIssue.number, stage });
      return;
    }

    console.log("tick: running agent", { issueNumber: activeIssue.number, stage, role });

    const branch = issueBranchName(activeIssue);
    ensureBranch(this.config, branch);

    // Build extra context: PR link + review summary for fix and self_fix stages
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    if (role === "fix" || selfFixingLevel(stage) !== null) {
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
    const prompt = buildPrompt(role, stage, activeIssue, extraContext);

    let signal;
    try {
      const output = await runAgent(this.config, stage, prompt);
      signal = parseSignal(output);

      if (signal.type === "BLOCKED") {
        this.taskStore.markBlocked(task.id, signal, stage);
      } else if (signal.type === "FAILED") {
        this.taskStore.markFailed(task.id, signal.summary);
      } else {
        if (stage === "in_dev" || isFixingStage(stage)) {
          const commitMessage =
            stage === "in_dev"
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

        if (next.nextStage === "done" && (signal.outcome === "approved" || selfFixingLevel(stage) !== null)) {
          const prRef = await ensurePullRequest(client, this.config, activeIssue, branch);
          await mergePullRequest(client, this.config, prRef.number);
          checkoutBaseBranch(this.config);
        }

        this.taskStore.markSucceeded(task.id, signal);

        console.log("tick: received signal", {
          issueNumber: activeIssue.number,
          stage,
          role,
          signalType: signal.type,
          outcome: signal.outcome ?? null,
          nextStage: next.nextStage
        });

        await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
        await setPipelineStage(client, this.config, activeIssue, next.nextStage);
        console.log("tick: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
        return;
      }
    } catch (error) {
      const errorSummary = error instanceof Error ? error.message : String(error);
      this.taskStore.markFailed(task.id, errorSummary);

      if (stage === "verifying" && /not mergeable/i.test(errorSummary)) {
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
          console.log("tick: retry scheduled", {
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

    console.log("tick: received signal", {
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
    console.log("tick: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
  }
}
