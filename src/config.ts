import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "smol-toml";

// ── TOML schema ────────────────────────────────────────────────────────────────

interface AgentRoleConfig {
  backend?: string;
  model?: string;
  command?: string;
}

interface TomlConfig {
  github: {
    owner: string;
    repo: string;
    base_branch?: string;
    remote?: string;
  };
  coordinator: {
    workspace: string;
    db_path?: string;
    poll_interval_ms?: number;
    agent_timeout_ms?: number;
    agent_idle_timeout_ms?: number;
    max_retries?: number;
  };
  agent: AgentRoleConfig & {
    dev?: AgentRoleConfig;
    review?: AgentRoleConfig;
    fix?: AgentRoleConfig;
    verify?: AgentRoleConfig;
  };
}

// ── Backend command factory ────────────────────────────────────────────────────

const BACKENDS: Record<string, (model?: string) => string> = {
  codex: () => 'codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"',
  opencode: (model) =>
    model
      ? `opencode run --dangerously-skip-permissions --model ${model} "$AGENT_PROMPT"`
      : 'opencode run --dangerously-skip-permissions "$AGENT_PROMPT"'
};

function buildCommand(role: AgentRoleConfig, global: AgentRoleConfig): string {
  if (role.command) return role.command;
  const backend = role.backend ?? global.backend ?? "codex";
  const model = role.model ?? global.model;
  const factory = BACKENDS[backend];
  if (!factory) {
    throw new Error(`Unknown backend "${backend}". Supported: ${Object.keys(BACKENDS).join(", ")}`);
  }
  return factory(model);
}

// ── Public types & loader ──────────────────────────────────────────────────────

export interface AppConfig {
  githubToken: string;
  githubOwner: string;
  githubRepo: string;
  baseBranch: string;
  gitRemote: string;
  pollIntervalMs: number;
  agentTimeoutMs: number;
  agentIdleTimeoutMs: number;
  agentMaxRetries: number;
  coordinatorDbPath: string;
  workspacePath: string;
  devCommand: string;
  reviewCommand: string;
  fixCommand: string;
  verifyCommand: string;
}

export function loadConfig(configPath = "potts.toml"): AppConfig {
  const toml = parse(readFileSync(resolve(configPath), "utf8")) as unknown as TomlConfig;

  const githubToken = process.env.GITHUB_TOKEN;
  if (!githubToken) throw new Error("GITHUB_TOKEN environment variable is required");

  const g = toml.agent ?? {};

  return {
    githubToken,
    githubOwner: toml.github.owner,
    githubRepo: toml.github.repo,
    baseBranch: toml.github.base_branch ?? "main",
    gitRemote: toml.github.remote ?? "origin",
    pollIntervalMs: toml.coordinator.poll_interval_ms ?? 5000,
    agentTimeoutMs: toml.coordinator.agent_timeout_ms ?? 0,
    agentIdleTimeoutMs: toml.coordinator.agent_idle_timeout_ms ?? 300_000,
    agentMaxRetries: toml.coordinator.max_retries ?? 3,
    coordinatorDbPath: toml.coordinator.db_path ?? ".potts/coordinator.sqlite",
    workspacePath: toml.coordinator.workspace,
    devCommand: buildCommand(g.dev ?? {}, g),
    reviewCommand: buildCommand(g.review ?? {}, g),
    fixCommand: buildCommand(g.fix ?? {}, g),
    verifyCommand: buildCommand(g.verify ?? {}, g)
  };
}
