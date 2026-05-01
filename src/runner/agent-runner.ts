import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { BACKENDS } from "../config.js";
import type { AppConfig } from "../config.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import type { PipelineStage } from "../types.js";
import { selectSkillForRun, type SkillSelectionReason, type SkillSelectionResult } from "./skill-selector.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  switch (stage) {
    case "brainstorm":
    case "design":
    case "plan":
    case "dev":
      return config.devCommand;
    case "review":
      return config.reviewCommand;
    case "fix":
      return config.fixCommand;
    default:
      throw new Error(`no agent command for stage: ${stage}`);
  }
}

function safeReadable(path: string): boolean {
  try {
    readFileSync(path, "utf8");
    return true;
  } catch {
    return false;
  }
}

export interface RunAgentOptions {
  manualOverrideSkill?: string;
}

function appendStagePromptLog(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent: AgentDefinition | undefined
): void {
  try {
    const logDir = dirname(config.coordinatorDbPath);
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, "agent-prompts.log");
    const ts = new Date().toISOString();
    const header = [
      `ts=${ts}`,
      `stage=${stage}`,
      `agent=${agent?.name ?? "default"}`,
      `backend=${agent?.backend ?? "default"}`,
      `model=${agent?.model ?? "default"}`,
    ].join(" ");

    appendFileSync(
      logPath,
      `${header}\nstage_prompt_begin\n${prompt}\nstage_prompt_end\n\n`,
      "utf8"
    );
  } catch {
    // Logging should never break agent execution.
  }
}

function isSkillCompatibleWithBackend(skillPath: string, backend: AgentDefinition["backend"]): boolean {
  if (skillPath.startsWith("/")) {
    if (skillPath.includes("/.claude/")) {
      return backend === "claude";
    }
    if (skillPath.includes("/.codex/")) {
      return backend === "codex" || backend === "opencode";
    }
  }
  // Project-local or unknown skill roots are treated as backend-agnostic.
  return true;
}

export function formatSkillDecisionLog(input: {
  selectedSkill: string | null;
  reason: SkillSelectionReason;
  stage: PipelineStage;
  fallback: boolean;
}): string {
  return `skill_selected=${input.selectedSkill ?? "none"} reason=${input.reason} stage=${input.stage} fallback=${input.fallback}`;
}

export function buildFinalPromptForTest(input: {
  selectedSkillPath?: string | null;
  selectedSkillContent?: string;
  agentPrompt?: string | null;
  basePrompt: string;
}): string {
  const parts: string[] = [];
  if (input.selectedSkillPath && input.selectedSkillContent != null) {
    parts.push(`--- skill: ${input.selectedSkillPath} ---\n${input.selectedSkillContent}`);
  }
  if (input.agentPrompt) {
    parts.push(input.agentPrompt);
  }
  parts.push(input.basePrompt);
  return parts.join("\n\n");
}

function buildPrompt(
  basePrompt: string,
  stage: PipelineStage,
  agent: AgentDefinition | undefined,
  options?: RunAgentOptions
): { finalPrompt: string; selection: SkillSelectionResult } {
  const parts: string[] = [];
  const compatibleSkills = (agent?.skills ?? []).filter((path) => isSkillCompatibleWithBackend(path, agent?.backend ?? "codex"));

  const selection = selectSkillForRun({
    stage,
    agentSkills: compatibleSkills,
    manualOverrideSkill: options?.manualOverrideSkill,
    isReadable: safeReadable,
  });

  if (selection.selectedSkill) {
    try {
      const content = readFileSync(selection.selectedSkill, "utf8");
      parts.push(`--- skill: ${selection.selectedSkill} ---\n${content}`);
    } catch {
      // Should not happen due to pre-check, but stay resilient.
    }
  }

  if (agent?.prompt) {
    parts.push(agent.prompt);
  }

  parts.push(basePrompt);
  return { finalPrompt: parts.join("\n\n"), selection };
}

export interface AbortableAgentRun {
  result: Promise<string>;
  abort: (signal?: string) => void;
}

export function runAgentAbortable(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent?: AgentDefinition,
  onChunk?: (chunk: string) => void,
  options?: RunAgentOptions
): AbortableAgentRun {
  const command = agent
    ? (BACKENDS[agent.backend]?.(agent.model ?? undefined) ?? commandForStage(config, stage))
    : commandForStage(config, stage);

  appendStagePromptLog(config, stage, prompt, agent);

  const built = buildPrompt(prompt, stage, agent, options);
  const finalPrompt = built.finalPrompt;
  onChunk?.(`${formatSkillDecisionLog({
    selectedSkill: built.selection.selectedSkill,
    reason: built.selection.reason,
    stage,
    fallback: built.selection.fallback,
  })}\n`);
  const shell = process.env.SHELL || "/bin/zsh";

  let child: ReturnType<typeof spawn> | null = null;
  let aborted = false;

  const result = new Promise<string>((resolve, reject) => {
    child = spawn(command, {
      cwd: config.workspacePath,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, AGENT_PROMPT: finalPrompt }
    });

    let stdout = "";
    let stderr = "";
    let hardTimedOut = false;
    let idleTimedOut = false;

    const hardTimeout =
      config.agentTimeoutMs > 0
        ? setTimeout(() => { hardTimedOut = true; child?.kill("SIGTERM"); }, config.agentTimeoutMs)
        : null;

    let idleTimeout: NodeJS.Timeout | null = null;
    const resetIdleTimeout = () => {
      if (config.agentIdleTimeoutMs <= 0) return;
      if (idleTimeout) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => { idleTimedOut = true; child?.kill("SIGTERM"); }, config.agentIdleTimeoutMs);
    };
    resetIdleTimeout();

    if (child.stdout) {
      child.stdout.on("data", (chunk) => { const s = chunk.toString(); stdout += s; onChunk?.(s); resetIdleTimeout(); });
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk) => { const s = chunk.toString(); stderr += s; onChunk?.(s); resetIdleTimeout(); });
    }

    child.on("error", (error) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);
      reject(new Error(`agent process could not start with shell ${shell}: ${error.message}`));
    });

    child.on("exit", (code) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);

      if (aborted) {
        reject(new Error(`agent process aborted by user`));
        return;
      }

      if (hardTimedOut) {
        const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
        reject(new Error(`agent process timed out after ${config.agentTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (idleTimedOut) {
        const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
        reject(new Error(`agent process idle timed out after ${config.agentIdleTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (code === 0) { resolve(stdout); return; }

      const output = stderr || stdout;
      reject(new Error(`agent process failed: ${output.slice(-1500)}`));
    });
  });

  return {
    result,
    abort: (signal: string = "SIGTERM") => {
      aborted = true;
      if (child) {
        child.kill(signal as any);
      }
    }
  };
}

export async function runAgent(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent?: AgentDefinition,
  onChunk?: (chunk: string) => void,
  options?: RunAgentOptions
): Promise<string> {
  const { result } = runAgentAbortable(config, stage, prompt, agent, onChunk, options);
  return result;
}
