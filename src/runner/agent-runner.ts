import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { BACKENDS } from "../config.js";
import type { AppConfig } from "../config.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import type { PipelineStage } from "../types.js";
import { fixLevel, reviewLevel, selfFixLevel } from "../pipeline/state-machine.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  const rl = reviewLevel(stage);
  if (rl !== null) return config.reviewCommands[rl - 1];

  const fl = fixLevel(stage);
  if (fl !== null) return config.fixCommands[fl - 1];

  const sfl = selfFixLevel(stage);
  if (sfl !== null) return config.reviewCommands[sfl - 1]; // reviewer handles self-fix

  switch (stage) {
    case "brainstorm": return config.devCommand;
    case "design":     return config.devCommand;
    case "plan":       return config.devCommand;
    case "dev":        return config.devCommand;
    case "verify":     return config.verifyCommand;
    default:           throw new Error(`no agent command for stage: ${stage}`);
  }
}

function buildPrompt(basePrompt: string, agent: AgentDefinition | undefined): string {
  const parts: string[] = [];

  if (agent?.skills?.length) {
    for (const skillPath of agent.skills) {
      try {
        const content = readFileSync(skillPath, "utf8");
        parts.push(`--- skill: ${skillPath} ---\n${content}`);
      } catch {
        // skill file missing — skip silently
      }
    }
  }

  if (agent?.prompt) {
    parts.push(agent.prompt);
  }

  parts.push(basePrompt);
  return parts.join("\n\n");
}

export async function runAgent(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent?: AgentDefinition
): Promise<string> {
  const command = agent
    ? (BACKENDS[agent.backend]?.(agent.model ?? undefined) ?? commandForStage(config, stage))
    : commandForStage(config, stage);

  const finalPrompt = buildPrompt(prompt, agent);
  const shell = process.env.SHELL || "/bin/zsh";

  return await new Promise((resolve, reject) => {
    const child = spawn(command, {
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
        ? setTimeout(() => { hardTimedOut = true; child.kill("SIGTERM"); }, config.agentTimeoutMs)
        : null;

    let idleTimeout: NodeJS.Timeout | null = null;
    const resetIdleTimeout = () => {
      if (config.agentIdleTimeoutMs <= 0) return;
      if (idleTimeout) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => { idleTimedOut = true; child.kill("SIGTERM"); }, config.agentIdleTimeoutMs);
    };
    resetIdleTimeout();

    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); resetIdleTimeout(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); resetIdleTimeout(); });

    child.on("error", (error) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);
      reject(new Error(`agent process could not start with shell ${shell}: ${error.message}`));
    });

    child.on("exit", (code) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);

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
}
