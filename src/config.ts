import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "smol-toml";
import type { ProjectConfig } from "./coordinator-manager.js";

interface AgentRoleConfig {
  backend?: string;
  model?: string;
  command?: string;
}

interface TomlConfig {
  // Legacy single-project format
  github?: {
    owner: string;
    repo: string;
    base_branch?: string;
    remote?: string;
  };
  coordinator?: {
    workspace: string;
    db_path?: string;
    poll_interval_ms?: number;
    agent_timeout_ms?: number;
    agent_idle_timeout_ms?: number;
    max_retries?: number;
    review_layers?: number;
    max_review_fix_loops?: number;
  };
  agent?: AgentRoleConfig & {
    dev?: AgentRoleConfig;
    review_1?: AgentRoleConfig;
    review_2?: AgentRoleConfig;
    review_3?: AgentRoleConfig;
    fixing_1?: AgentRoleConfig;
    fixing_2?: AgentRoleConfig;
    fixing_3?: AgentRoleConfig;
    verify?: AgentRoleConfig;
  };
  // Multi-project format
  projects?: Array<{
    id?: string;
    name?: string;
    description?: string;
    language?: string;
    color?: string;
    glyph?: string;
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
      review_layers?: number;
      max_review_fix_loops?: number;
    };
    agent?: AgentRoleConfig & {
      dev?: AgentRoleConfig;
      review_1?: AgentRoleConfig;
      review_2?: AgentRoleConfig;
      review_3?: AgentRoleConfig;
      fixing_1?: AgentRoleConfig;
      fixing_2?: AgentRoleConfig;
      fixing_3?: AgentRoleConfig;
      verify?: AgentRoleConfig;
    };
  }>;
}

export const BACKENDS: Record<string, (model?: string) => string> = {
  claude: (model?) =>
    model
      ? `claude --dangerously-skip-permissions --model ${model} -p "$AGENT_PROMPT"`
      : 'claude --dangerously-skip-permissions -p "$AGENT_PROMPT"',
  codex: () => 'codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"',
  opencode: (model?) =>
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
  reviewLayers: number;
  maxReviewFixLoops: number;
  devCommand: string;
  reviewCommands: [string, string, string];
  fixCommands: [string, string, string];
  verifyCommand: string;
}

function buildAppConfig(
  github: NonNullable<TomlConfig['github']>,
  coordinator: NonNullable<TomlConfig['coordinator']>,
  agentCfg: NonNullable<TomlConfig['agent']>,
  githubToken: string
): AppConfig {
  const g = agentCfg;
  return {
    githubToken,
    githubOwner: github.owner,
    githubRepo: github.repo,
    baseBranch: github.base_branch ?? "main",
    gitRemote: github.remote ?? "origin",
    pollIntervalMs: coordinator.poll_interval_ms ?? 5000,
    agentTimeoutMs: coordinator.agent_timeout_ms ?? 0,
    agentIdleTimeoutMs: coordinator.agent_idle_timeout_ms ?? 300_000,
    agentMaxRetries: coordinator.max_retries ?? 3,
    coordinatorDbPath: coordinator.db_path ?? ".potts/coordinator.sqlite",
    workspacePath: coordinator.workspace,
    reviewLayers: Math.min(3, Math.max(1, coordinator.review_layers ?? 1)),
    maxReviewFixLoops: Math.max(1, coordinator.max_review_fix_loops ?? 3),
    devCommand: buildCommand(g.dev ?? {}, g),
    reviewCommands: [
      buildCommand(g.review_1 ?? {}, g),
      buildCommand(g.review_2 ?? {}, g),
      buildCommand(g.review_3 ?? {}, g)
    ],
    fixCommands: [
      buildCommand(g.fixing_1 ?? {}, g),
      buildCommand(g.fixing_2 ?? {}, g),
      buildCommand(g.fixing_3 ?? {}, g)
    ],
    verifyCommand: buildCommand(g.verify ?? {}, g)
  };
}

export function loadConfig(configPath = "potts.toml"): AppConfig {
  const toml = parse(readFileSync(resolve(configPath), "utf8")) as unknown as TomlConfig;
  const githubToken = process.env.GITHUB_TOKEN;
  if (!githubToken) throw new Error("GITHUB_TOKEN environment variable is required");
  if (!toml.github || !toml.coordinator) throw new Error("potts.toml must have [github] and [coordinator] sections");
  return buildAppConfig(toml.github, toml.coordinator, toml.agent ?? {}, githubToken);
}

/** Load all projects — supports both [[projects]] array and legacy single-project format.
 *  If both are present (e.g. after appending [[projects]] to a legacy file),
 *  includes both — the legacy project is included unless its id is already in [[projects]]. */
export function loadAllProjects(configPath = "potts.toml"): ProjectConfig[] {
  const toml = parse(readFileSync(resolve(configPath), "utf8")) as unknown as TomlConfig;
  const githubToken = process.env.GITHUB_TOKEN ?? "";

  const results: ProjectConfig[] = [];

  // Multi-project format — merge global [agent] defaults into each project's agent config
  if (Array.isArray(toml.projects) && toml.projects.length > 0) {
    const globalAgent = (toml.agent ?? {}) as Record<string, unknown>;
    for (const proj of toml.projects) {
      const id = proj.id ?? `${proj.github.owner}-${proj.github.repo}`;
      const name = proj.name ?? proj.github.repo;
      // Merge global [agent] defaults with per-project [projects.agent] overrides (2-level deep)
      const projAgent = proj.agent as Record<string, unknown> | undefined;
      const merged: Record<string, unknown> = { ...globalAgent, ...(projAgent ?? {}) };
      for (const roleKey of ['dev','review_1','review_2','review_3','fixing_1','fixing_2','fixing_3','verify']) {
        const g = globalAgent[roleKey] as Record<string, unknown> | undefined;
        const p = projAgent?.[roleKey] as Record<string, unknown> | undefined;
        if (g || p) merged[roleKey] = { ...(g ?? {}), ...(p ?? {}) };
      }
      const base = buildAppConfig(proj.github, proj.coordinator, merged as NonNullable<TomlConfig['agent']>, githubToken);
      results.push({ ...base, id, name, description: proj.description, language: proj.language, color: proj.color, glyph: proj.glyph });
    }
  }

  // Legacy single-project format — include only if not already covered by [[projects]]
  if (toml.github && toml.coordinator) {
    const id = `${toml.github.owner}-${toml.github.repo}`;
    if (!results.find((p) => p.id === id)) {
      const name = toml.github.repo;
      const base = buildAppConfig(toml.github, toml.coordinator, toml.agent ?? {}, githubToken);
      results.push({ ...base, id, name });
    }
  }

  return results;
}
