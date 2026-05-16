import type { AppConfig } from "./config.js";
import { randomUUID } from "node:crypto";
import type { CoordinatorEvent } from "./coordinator-manager.js";
import {
  checkoutBaseBranch,
  commitAllChanges,
  ensureBranch,
  isBranchAheadOfBase,
  issueBranchName,
  pushBranch,
  resolveBaseBranch,
} from "./git/workflow.js";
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
import { appendSignalParseFailureLog, backendSupportsNativeStructuredOutput, extractSignalPayload, inferSessionIdFromOutput, runAgent, runAgentAbortable, type AbortableAgentRun } from "./runner/agent-runner.js";
import { buildPrompt } from "./runner/prompts.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";
import { TaskStore } from "./storage/task-store.js";
import type { AgentStore } from "./storage/agent-store.js";

function isFixingStage(stage: PipelineStage): boolean {
  return stage === "fix";
}

function isFixComment(body: string): boolean {
  return /Status update: fix/.test(body) && body.includes("Signal: FIX_COMPLETE");
}

function findLatestFixSummary(comments: string[]): string | null {
  for (const body of [...comments].reverse()) {
    if (isFixComment(body)) return body;
  }
  return null;
}

function truncateContextBlock(text: string, maxChars = 2600): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n...[truncated ${omitted} chars]`;
}

function formatReviewHistoryForPrompt(entries: string[]): string {
  const recent = entries.slice(-2);
  const joined = recent.join("\n---\n");
  return truncateContextBlock(joined, 3200);
}

function summarizeSignalPayload(payload: string, maxChars = 500): string {
  const compact = payload.replace(/\s+/g, " ").trim();
  if (compact.length <= maxChars) {
    return compact;
  }
  const omitted = compact.length - maxChars;
  return `${compact.slice(0, maxChars)}...[truncated ${omitted} chars]`;
}

function sessionLaneForStage(stage: PipelineStage): PipelineStage | null {
  if (stage === "dev" || stage === "fix") return "dev";
  if (stage === "review") return "review";
  return null;
}

export function shouldAutoCompleteNoopDev(
  stage: PipelineStage,
  signalType: string,
  committed: boolean,
  branchHasWork: boolean
): boolean {
  return stage === "dev" && signalType === "DEV_COMPLETE" && !committed && !branchHasWork;
}

export function shouldPushBranchForPr(committed: boolean, branchHasWork: boolean): boolean {
  return committed || branchHasWork;
}

export function buildDevCompletionCommitBody(issue: { number: number; title: string }, verificationSummary: string): string {
  return [
    "What changed",
    `- Completed issue #${issue.number}: ${issue.title}.`,
    "",
    "Why",
    `- Implements the GitHub issue acceptance intent for #${issue.number}.`,
    "",
    "How verified",
    `- ${verificationSummary}`,
    "",
    "Risks",
    "- Risk assessment is based on the agent verification summary and subsequent review pipeline.",
  ].join("\n");
}

function buildDevPrBody(issue: { number: number; title: string }, signalSummary: string): string {
  return [
    "What changed",
    `- Completed issue #${issue.number}: ${issue.title}.`,
    "",
    "Why",
    `- Addresses issue #${issue.number} requirements.`,
    "",
    "How verified",
    `- ${signalSummary || "Validated by agent run."}`,
    "",
    "Risks",
    "- Low to moderate; follow-up review may request adjustments.",
  ].join("\n");
}

const NON_RETRYABLE_SIGNAL_FAILURE_PATTERNS: RegExp[] = [
  /signal payload contains placeholder summary/i,
  /signal payload missing required fields/i,
  /signal protocol violation/i,
];

export function isNonRetryableAgentFailure(errorSummary: string): boolean {
  return NON_RETRYABLE_SIGNAL_FAILURE_PATTERNS.some((pattern) => pattern.test(errorSummary));
}

interface RunningAgentProcess {
  issueNumber: number;
  abort: () => void;
}

interface ManualTriggerOptions {
  skillPath?: string;
  sessionId?: string;
}

export function shouldBootstrapStageLaneSession(
  stage: PipelineStage,
  lane: PipelineStage | null,
  backend: "claude" | "codex" | "opencode" | undefined,
  existingSessionId: string | null
): boolean {
  if (existingSessionId) return false;
  if (stage === "dev" && lane === "dev") return true;
  if (stage === "review" && lane === "review") return true;
  return false;
}

function sessionModeForBootstrap(
  backend: "claude" | "codex" | "opencode" | undefined
): "resume" | "session-id" {
  // Backends that can create/attach a named session directly should prefer
  // explicit session-id mode for the first dev run.
  if (backend === "claude" || backend === "opencode") return "session-id";
  // For backends without explicit session-id create semantics, keep resume mode.
  return "resume";
}

const AGENT_ABORT_SENTINEL = "[potts:agent-aborted]";

export class Coordinator {
  private readonly taskStore: TaskStore;
  private runningAgent: RunningAgentProcess | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly agentStore?: AgentStore,
    private readonly onEvent?: (event: CoordinatorEvent) => void,
    private readonly projectId: string = "default"
  ) {
    this.taskStore = new TaskStore(config.coordinatorDbPath, this.projectId);
  }

  async tick(): Promise<void> {
    console.log("[potts-diag] tick-build=2026-05-16-label-debug-v4");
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

      const branch = issueBranchName(nextIssue);
      console.log("tick: step ensureBranch:start", { issueNumber: nextIssue.number, branch });
      await ensureBranch(this.config, branch);
      console.log("tick: step ensureBranch:done", { issueNumber: nextIssue.number, branch });

      console.log("tick: step setPipelineStage:start", { issueNumber: nextIssue.number, targetStage: "dev" });
      const movedToDev = await setPipelineStage(client, this.config, nextIssue, "dev");
      console.log("tick: step setPipelineStage:done", { issueNumber: nextIssue.number, movedToDev });
      if (!movedToDev) {
        throw new Error(
          `Cannot move issue #${nextIssue.number} to pipeline:dev. ` +
          "GitHub token likely lacks Issues write permission for labels."
        );
      }
      const postMoveIssues = await listOpenIssues(client, this.config);
      const postMoveIssue = postMoveIssues.find((i) => i.number === nextIssue.number);
      console.log("tick: post-move labels", {
        issueNumber: nextIssue.number,
        labels: postMoveIssue?.labels ?? [],
        detectedStage: postMoveIssue ? readPipelineStage(postMoveIssue.labels) : null,
      });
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
      console.log("tick: step addIssueComment:done", { issueNumber: nextIssue.number });
      this.onEvent?.({
        type: "stage-changed",
        issueNumber: nextIssue.number,
        from: "todo",
        to: "dev",
        summary: "Coordinator selected issue and moved it to dev.",
      });
      console.log("tick: moved issue to dev", { issueNumber: nextIssue.number });
      return;
    }

    await this.runActiveIssue(client, activeIssue);
  }

  private async runActiveIssue(
    client: Octokit,
    activeIssue: any,
    options?: ManualTriggerOptions,
    forcedStage?: PipelineStage
  ): Promise<void> {
    const stage = (forcedStage ?? readPipelineStage(activeIssue.labels)) as PipelineStage | null;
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
            const movedToDone = await setPipelineStage(client, this.config, activeIssue, "done");
            if (!movedToDone) {
              throw new Error(
                `Cannot move issue #${activeIssue.number} to pipeline:done. ` +
                "GitHub token likely lacks Issues write permission for labels."
              );
            }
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
        extraContext = [extraContext, "", `Latest review summary:\n${truncateContextBlock(latestReviewSummary, 2000)}`]
          .filter(Boolean)
          .join("\n");
      }
    }

    if (stage === "dev" && devRetryCount > 0 && comments.length > 0) {
      const allReviews = findAllReviewSummaries(comments);
      if (allReviews.length > 0) {
        extraContext = [extraContext, `Review history:\n${formatReviewHistoryForPrompt(allReviews)}`]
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
    const stageDefaultSkill = agent?.id != null
      ? this.agentStore?.getAgentStageDefaultSkill(agent.id, stage) ?? null
      : null;

    // Enforce same-context loops:
    // - dev agent is pinned to fix stage for this issue.
    // - review agent is pinned for re-review passes for this issue.
    if (agent?.id != null) {
      this.agentStore?.bindIssueContext(activeIssue.number, stage, agent.id);
    }

    const sessionLane = sessionLaneForStage(stage);
    let sessionIdForRun: string | undefined;
    let sessionModeForRun: "resume" | "session-id" = "resume";

    if (this.agentStore) {
      const devOwner = this.agentStore.getIssueAgentOverride(activeIssue.number, "dev");
      const reviewOwner = this.agentStore.getIssueAgentOverride(activeIssue.number, "review");
      const fixOwner = this.agentStore.getIssueAgentOverride(activeIssue.number, "fix");
      const contextLines = [
        devOwner ? `Context owner (dev): ${this.agentStore.getAgent(devOwner.agentId)?.name ?? `agent#${devOwner.agentId}`}` : null,
        reviewOwner ? `Context owner (review): ${this.agentStore.getAgent(reviewOwner.agentId)?.name ?? `agent#${reviewOwner.agentId}`}` : null,
        fixOwner ? `Context owner (fix): ${this.agentStore.getAgent(fixOwner.agentId)?.name ?? `agent#${fixOwner.agentId}`}` : null,
      ].filter(Boolean) as string[];

      if (contextLines.length > 0) {
        extraContext = [extraContext, "", ...contextLines].filter(Boolean).join("\n");
      }

      if (agent?.id != null && sessionLane) {
        let sessionId = this.agentStore.getIssueStageSessionId(activeIssue.number, sessionLane, agent.id);

        if (shouldBootstrapStageLaneSession(stage, sessionLane, agent.backend, sessionId)) {
          sessionId = randomUUID();
          this.agentStore.setIssueStageSessionId(activeIssue.number, sessionLane, agent.id, sessionId);
          sessionModeForRun = sessionModeForBootstrap(agent.backend);
        }

        if (sessionId) {
          sessionIdForRun = sessionId;
          extraContext = [extraContext, "", `Session lane: ${sessionLane}`, `Session ID: ${sessionId}`]
            .filter(Boolean)
            .join("\n");
        }
      }
    }

    if (stage === "review") {
      if (comments.length === 0) {
        comments = await listIssueComments(client, this.config, activeIssue);
      }

      if (fixingLoopCount > 0) {
        const latestFixSummary = findLatestFixSummary(comments);
        const allReviews = findAllReviewSummaries(comments);

        if (latestFixSummary) {
          extraContext = [extraContext, "", `Latest fix summary:\n${truncateContextBlock(latestFixSummary, 2000)}`]
            .filter(Boolean)
            .join("\n");
        }
        if (allReviews.length > 0) {
          extraContext = [extraContext, "", `Review history:\n${formatReviewHistoryForPrompt(allReviews)}`]
            .filter(Boolean)
            .join("\n");
        }
      }
    }

    const outputProtocolForRun = backendSupportsNativeStructuredOutput(agent?.backend)
      ? "json-object"
      : "envelope";
    const prompt = buildPrompt(role, stage, activeIssue, extraContext, outputProtocolForRun);

    let signal;
    try {
      const onChunk = this.onEvent
        ? (chunk: string) => this.onEvent!({ type: "agent-output", issueNumber: activeIssue.number, chunk })
        : undefined;
      
      // Create abortable agent run and track it
      const agentRun = runAgentAbortable(this.config, stage, prompt, agent, onChunk, {
        manualOverrideSkill: options?.skillPath,
        sessionId: sessionIdForRun,
        sessionMode: sessionModeForRun,
        outputProtocol: outputProtocolForRun,
        stageDefaultSkill,
        skillsDir: this.config.skillsDir,
      });
      this.runningAgent = {
        issueNumber: activeIssue.number,
        abort: () => agentRun.abort()
      };
      
      try {
        const output = await agentRun.result;
        if (this.agentStore && agent?.id != null && sessionLane) {
          const inferred = inferSessionIdFromOutput(output, agent.backend);
          if (inferred) {
            this.agentStore.setIssueStageSessionId(activeIssue.number, sessionLane, agent.id, inferred);
          }
        }
        const signalPayload = extractSignalPayload(output);
        try {
          signal = parseSignal(signalPayload);
        } catch (parseError) {
          const parseMessage = parseError instanceof Error ? parseError.message : String(parseError);
          appendSignalParseFailureLog({
            config: this.config,
            stage,
            agent,
            issueNumber: activeIssue.number,
            reason: parseMessage,
            rawOutput: output,
            extractedPayload: signalPayload,
          });
          throw new Error(
            `${parseMessage}; signal_payload=${summarizeSignalPayload(signalPayload)}`
          );
        }
      } finally {
        // Clear the running agent reference
        if (this.runningAgent?.issueNumber === activeIssue.number) {
          this.runningAgent = null;
        }
        // Always emit stop sentinel so UI running state is cleared even when
        // stage labels fail to transition or process exits unexpectedly.
        this.onEvent?.({
          type: "agent-output",
          issueNumber: activeIssue.number,
          chunk: AGENT_ABORT_SENTINEL,
        });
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
          const commitBody = stage === "dev"
            ? buildDevCompletionCommitBody(activeIssue, signal.summary)
            : undefined;

          const committed = await commitAllChanges(this.config, commitMessage, commitBody);
          const baseBranch = await resolveBaseBranch(this.config);
          const branchHasWork = await isBranchAheadOfBase(this.config, branch, baseBranch);

          if (shouldAutoCompleteNoopDev(stage, signal.type, committed, branchHasWork)) {
            this.taskStore.markSucceeded(task.id, signal);
            await addIssueComment(
              client,
              this.config,
              activeIssue,
              [
                "Auto-resolved: done",
                "",
                `Signal: ${signal.type}`,
                signal.summary,
                "No new commits were required because the acceptance criteria are already satisfied.",
              ].join("\n")
            );
            await setPipelineStage(client, this.config, activeIssue, "done");
            this.onEvent?.({
              type: "stage-changed",
              issueNumber: activeIssue.number,
              from: stage,
              to: "done",
              summary: signal.summary,
            });
            console.log("runActiveIssue: auto-completed no-op dev issue", {
              issueNumber: activeIssue.number,
              stage,
              signalType: signal.type,
            });
            return;
          }

          if (!committed && !branchHasWork) {
            throw new Error(`No code changes found on ${branch}; cannot create PR without commits.`);
          }

          let prBody: string | undefined;
          if (stage === "dev") {
            prBody = buildDevPrBody(activeIssue, signal.summary);
          }

          if (shouldPushBranchForPr(committed, branchHasWork)) {
            await pushBranch(this.config, branch);
          }

          if (shouldPushBranchForPr(committed, branchHasWork)) {
            await ensurePullRequest(client, this.config, activeIssue, branch, prBody);
          }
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
        const stageUpdated = await setPipelineStage(client, this.config, activeIssue, next.nextStage);
        if (!stageUpdated) {
          throw new Error(
            `Cannot move issue #${activeIssue.number} to pipeline:${next.nextStage}. ` +
            "GitHub token likely lacks Issues write permission for labels."
          );
        }
        this.onEvent?.({ type: 'stage-changed', issueNumber: activeIssue.number, from: stage, to: next.nextStage, summary: signal.summary });
        console.log("runActiveIssue: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
        return;
      }
    } catch (error) {
      const errorSummary = error instanceof Error ? error.message : String(error);
      const isSessionNotFound = /session not found/i.test(errorSummary);
      if (isSessionNotFound && this.agentStore && agent?.id != null && sessionLane) {
        this.agentStore.deleteIssueStageSessionId(activeIssue.number, sessionLane, agent.id);
      }

      // User-initiated abort: don't count toward the retry/blocked budget so
      // the user can stop and restart freely without locking the issue.
      if (errorSummary === "agent process aborted by user") {
        this.taskStore.markAborted(task.id, errorSummary);
        return;
      }

      this.taskStore.markFailed(task.id, errorSummary);

      const nonRetryableFailure = isNonRetryableAgentFailure(errorSummary);

      if (!nonRetryableFailure && attempt < this.config.agentMaxRetries) {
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
    const stageUpdated = await setPipelineStage(client, this.config, activeIssue, next.nextStage);
    if (!stageUpdated) {
      throw new Error(
        `Cannot move issue #${activeIssue.number} to pipeline:${next.nextStage}. ` +
        "GitHub token likely lacks Issues write permission for labels."
      );
    }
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
      const stageApplied = await setPipelineStage(client, this.config, issue, "dev");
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
      await this.runActiveIssue(client, refreshedIssue, options, stageApplied ? undefined : "dev");
      return;
    }

    if (stage === "done") {
      throw new Error(`Issue #${issueNumber} is in stage '${stage}' and cannot be triggered`);
    }

    if (stage === "blocked") {
      const recoverStage = this.taskStore.getLatestBlockedRecoveryStage(issueNumber) ?? "dev";
      console.log("tickForIssue: recovering blocked issue", { issueNumber, recoverStage });

      const stageApplied = await setPipelineStage(client, this.config, issue, recoverStage);
      await addIssueComment(
        client,
        this.config,
        issue,
        [
          `Status update: ${recoverStage}`,
          "",
          "Manual recovery triggered from blocked state.",
          `Resuming stage: ${recoverStage}`,
        ].join("\n")
      );
      this.onEvent?.({ type: "stage-changed", issueNumber, from: "blocked", to: recoverStage });

      const refreshedIssues = await listOpenIssues(client, this.config);
      const refreshedIssue = refreshedIssues.find((i) => i.number === issueNumber);
      if (!refreshedIssue) {
        throw new Error(`Issue #${issueNumber} disappeared after recovering from blocked stage`);
      }

      await this.runActiveIssue(client, refreshedIssue, options, stageApplied ? undefined : recoverStage);
      return;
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
    // Emit stop sentinel for the target issue even if no tracked process is
    // active, so stale UI running indicators can be cleared.
    this.onEvent?.({
      type: "agent-output",
      issueNumber,
      chunk: AGENT_ABORT_SENTINEL,
    });

    if (this.runningAgent?.issueNumber !== issueNumber) return;
    this.abortRunningAgent();
  }
}
