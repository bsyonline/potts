import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { BACKENDS } from "../config.js";
import type { AppConfig } from "../config.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import type { PipelineStage } from "../types.js";
import { selectSkillForRun, type SkillSelectionReason, type SkillSelectionResult } from "./skill-selector.js";

export const POTTS_SIGNAL_BEGIN = "POTTS_SIGNAL_BEGIN";
export const POTTS_SIGNAL_END = "POTTS_SIGNAL_END";
export const POTTS_SIGNAL_JSON_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    type: { type: "string" },
    summary: { type: "string" },
    outcome: { type: "string" },
    detailsUrl: { type: "string" },
  },
  required: ["type", "summary"],
  additionalProperties: true,
});

export type SignalOutputProtocol = "envelope" | "json-object";

export function backendSupportsNativeStructuredOutput(
  backend: AgentDefinition["backend"] | undefined
): boolean {
  return backend === "claude";
}

export function extractSignalEnvelope(output: string): string {
  const beginPositions: number[] = [];
  let cursor = 0;
  while (cursor < output.length) {
    const idx = output.indexOf(POTTS_SIGNAL_BEGIN, cursor);
    if (idx < 0) break;
    beginPositions.push(idx);
    cursor = idx + POTTS_SIGNAL_BEGIN.length;
  }

  if (beginPositions.length === 0) {
    throw new Error("agent output missing POTTS signal envelope begin marker");
  }

  // Streaming agents (e.g. codex) often print the same envelope twice, and
  // tool-call output (skill file dumps) can include placeholder envelopes
  // earlier in the stream. The agent's authoritative final answer is the
  // *last* well-formed envelope.
  for (let i = beginPositions.length - 1; i >= 0; i -= 1) {
    const beginIdx = beginPositions[i]!;
    const afterBegin = beginIdx + POTTS_SIGNAL_BEGIN.length;
    const endIdx = output.indexOf(POTTS_SIGNAL_END, afterBegin);
    if (endIdx < 0) continue;
    const payload = output.slice(afterBegin, endIdx).trim();
    if (payload) return payload;
  }

  throw new Error("agent output missing POTTS signal envelope end marker");
}

export function extractSignalPayload(output: string): string {
  try {
    return canonicalizeSignalPayload(extractSignalEnvelope(output));
  } catch (envelopeError) {
    const jsonEventPayload = extractSignalPayloadFromJsonEvents(output);
    if (jsonEventPayload) {
      return canonicalizeSignalPayload(jsonEventPayload);
    }

    const legacyMatches = [...output.matchAll(/```signal\s*([\s\S]*?)```/g)];
    const lastLegacyBlock = legacyMatches[legacyMatches.length - 1]?.[1]?.trim();
    if (lastLegacyBlock) {
      return canonicalizeSignalPayload(lastLegacyBlock);
    }

    const trimmed = output.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      return canonicalizeSignalPayload(trimmed);
    }

    const reason = envelopeError instanceof Error ? envelopeError.message : "unknown envelope parse error";
    const excerpt = output.replace(/\s+/g, " ").trim().slice(0, 220);
    return JSON.stringify({
      type: "BLOCKED",
      summary: `signal protocol violation: ${reason}. output_excerpt=${excerpt || "<empty>"}`,
      detailsUrl: "potts://agent-output",
    });
  }
}

function canonicalizeSignalPayload(payload: string): string {
  const seen = new Set<string>();
  let current = payload.trim();

  while (!seen.has(current) && seen.size < 6) {
    seen.add(current);

    // Try parsing as-is first. Aggressive unescaping breaks payloads whose
    // summary legitimately contains escaped quotes (e.g. JSON snippets like
    // `{\"status\":\"ok\"}` inside the summary string).
    try {
      const parsed = JSON.parse(current) as unknown;

      if (typeof parsed === "string") {
        // Doubly-encoded: parsed value is itself a JSON string. Recurse.
        current = parsed.trim();
        continue;
      }

      if (parsed && typeof parsed === "object") {
        const obj = parsed as { type?: unknown; summary?: unknown };
        if (typeof obj.type === "string" && typeof obj.summary === "string") {
          return JSON.stringify(parsed);
        }
      }

      return current;
    } catch {
      // Fall through to repair attempts only when strict parse fails.
    }

    // Prefer escape normalization over slash-stripping. Slash-stripping is a
    // last-resort hack that turns `\\nFOO` into `nFOO`; only apply when no
    // escape sequences exist to repair.
    const normalizedEscapes = current
      .replace(/\\n/g, "\n")
      .replace(/\\\"/g, '"')
      .trim();
    if (normalizedEscapes !== current) {
      current = normalizedEscapes;
      continue;
    }

    const trimmedSlashes = current.replace(/^\\+/, "").replace(/\\+$/, "").trim();
    if (trimmedSlashes !== current) {
      current = trimmedSlashes;
      continue;
    }

    return current;
  }

  return current;
}

function extractSignalPayloadFromJsonEvents(output: string): string | null {
  if (!output) return null;

  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => line.startsWith("{") || line.startsWith("["));

  if (lines.length === 0) return null;

  const candidates: string[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      collectStringLeaves(parsed, candidates);
    } catch {
      // Ignore non-JSON lines in mixed output.
    }
  }

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    for (const rawCandidate of expandCandidateVariants(candidates[i])) {
      const candidate = rawCandidate
        .replace(/\\n/g, "\n")
        .replace(/\\\"/g, '"')
        .trim();
      if (!candidate) continue;

      if (candidate.includes(POTTS_SIGNAL_BEGIN) && candidate.includes(POTTS_SIGNAL_END)) {
        try {
          return extractSignalEnvelope(candidate);
        } catch {
          // Keep scanning candidates.
        }
      }

      const legacyMatches = [...candidate.matchAll(/```signal\s*([\s\S]*?)```/g)];
      const lastLegacyBlock = legacyMatches[legacyMatches.length - 1]?.[1]?.trim();
      if (lastLegacyBlock) {
        return lastLegacyBlock;
      }

      if (candidate.startsWith("{") && candidate.endsWith("}")) {
        try {
          const obj = JSON.parse(candidate) as { type?: unknown; summary?: unknown };
          if (typeof obj.type === "string" && typeof obj.summary === "string") {
            return candidate;
          }
        } catch {
          // Not a signal object.
        }
      }
    }
  }

  return null;
}

function expandCandidateVariants(value: string): string[] {
  const variants = [value];
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed === "string") {
      variants.push(parsed);
    }
  } catch {
    // Not a JSON-encoded string.
  }
  return variants;
}

function collectStringLeaves(value: unknown, bucket: string[]): void {
  if (typeof value === "string") {
    bucket.push(value);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectStringLeaves(item, bucket);
    return;
  }

  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectStringLeaves(item, bucket);
    }
  }
}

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
  sessionId?: string;
  sessionMode?: "resume" | "session-id";
  outputProtocol?: SignalOutputProtocol;
  stageDefaultSkill?: string | null;
  skillsDir?: string;
}

function ensureSignalSchemaFile(config: AppConfig): string {
  const schemaPath = join(dirname(config.coordinatorDbPath), "signal.schema.json");
  writeFileSync(schemaPath, POTTS_SIGNAL_JSON_SCHEMA, "utf8");
  return schemaPath;
}

function applyNativeStructuredOutputArgs(
  command: string,
  agent: AgentDefinition | undefined,
  outputProtocol: SignalOutputProtocol | undefined
): string {
  if (!agent || outputProtocol !== "json-object") return command;

  if (agent.backend === "claude") {
    if (!command.includes("--output-format")) {
      command += " --output-format json";
    }
    if (!command.includes("--json-schema")) {
      command += ' --json-schema "$POTTS_SIGNAL_JSON_SCHEMA"';
    }
    return command;
  }

  if (agent.backend === "codex") {
    return command;
  }

  return command;
}

export function applyNativeStructuredOutputArgsForTest(
  command: string,
  backend: AgentDefinition["backend"] | undefined,
  outputProtocol: SignalOutputProtocol | undefined
): string {
  if (!backend) return applyNativeStructuredOutputArgs(command, undefined, outputProtocol);
  return applyNativeStructuredOutputArgs(command, { backend } as AgentDefinition, outputProtocol);
}

function applySessionArgs(
  command: string,
  agent: AgentDefinition | undefined,
  sessionId?: string,
  sessionMode: "resume" | "session-id" = "resume"
): string {
  if (!agent || !sessionId) return command;

  // Claude CLI resume behavior is more stable across concurrent shells when using
  // explicit --resume instead of --session-id in print mode.
  if (agent.backend === "claude") {
    if (command.includes("--session-id") || command.includes("--resume")) return command;
    if (sessionMode === "session-id") {
      return command.replace(" -p -- \"$AGENT_PROMPT\"", " --session-id \"$AGENT_SESSION_ID\" -p -- \"$AGENT_PROMPT\"");
    }
    return command.replace(" -p -- \"$AGENT_PROMPT\"", " --resume \"$AGENT_SESSION_ID\" -p -- \"$AGENT_PROMPT\"");
  }

  // codex resume requires a TTY stdin in current CLI behavior.
  // Our worker runs non-interactively, so keep codex on exec mode even when
  // session metadata exists to avoid immediate hard failures.
  if (agent.backend === "codex") {
    return command;
  }

  // opencode can continue by -s <session-id>.
  if (agent.backend === "opencode") {
    if (command.includes("--session") || command.includes(" -s ")) return command;
    if (command.startsWith("opencode run ")) {
      return command.replace("opencode run ", 'opencode run -s "$AGENT_SESSION_ID" ');
    }
    if (command.startsWith("opencode ")) {
      return command.replace("opencode ", 'opencode run -s "$AGENT_SESSION_ID" -- ');
    }
    return `opencode run -s "$AGENT_SESSION_ID" -- ${command}`;
  }

  return command;
}

function shouldRetryWithoutSession(
  output: string,
  backend: AgentDefinition["backend"] | undefined,
  sessionId?: string
): boolean {
  if (!backend || !sessionId) return false;

  const text = output.toLowerCase();
  if (!text) return false;

  if (backend === "claude") {
    return text.includes("no conversation found with session id")
      || text.includes("session id") && text.includes("already in use");
  }

  if (backend === "codex") {
    return text.includes("session") && (text.includes("not found") || text.includes("unknown"));
  }

  if (backend === "opencode") {
    return text.includes("session") && (text.includes("not found") || text.includes("does not exist") || text.includes("invalid"));
  }

  return false;
}

export function applySessionArgsForTest(
  command: string,
  backend: AgentDefinition["backend"] | undefined,
  sessionId?: string,
  sessionMode: "resume" | "session-id" = "resume"
): string {
  if (!backend) return applySessionArgs(command, undefined, sessionId, sessionMode);
  return applySessionArgs(command, { backend } as AgentDefinition, sessionId, sessionMode);
}

export function shouldRetryWithoutSessionForTest(
  output: string,
  backend: AgentDefinition["backend"] | undefined,
  sessionId?: string
): boolean {
  return shouldRetryWithoutSession(output, backend, sessionId);
}

export function inferSessionIdFromOutput(
  output: string,
  backend: AgentDefinition["backend"] | undefined,
): string | null {
  if (!output || !backend) return null;

  if (backend === "codex") {
    // codex session identifiers are typically UUID-like in non-interactive traces.
    const uuid = output.match(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/);
    return uuid?.[0] ?? null;
  }

  if (backend === "opencode") {
    const explicit = output.match(/(?:session(?:\s+id)?|session_id)\s*[:=]\s*([A-Za-z0-9_-]{8,})/i);
    if (explicit?.[1]) return explicit[1];
    const fromPath = output.match(/\/sessions?\/([A-Za-z0-9_-]{8,})/i);
    return fromPath?.[1] ?? null;
  }

  if (backend === "claude") {
    const explicit = output.match(/(?:session(?:\s+id)?|session_id)\s*[:=]\s*([A-Za-z0-9_-]{8,})/i);
    return explicit?.[1] ?? null;
  }

  return null;
}

type PromptLogKind = "stage" | "final";

interface PromptLogBlockInput {
  stage: PipelineStage;
  prompt: string;
  agentName?: string;
  backend?: string;
  model?: string;
  kind: PromptLogKind;
  timestamp?: string;
}

function formatLocalTimestamp(date = new Date()): string {
  const pad2 = (value: number) => String(value).padStart(2, "0");
  const pad3 = (value: number) => String(value).padStart(3, "0");

  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  const millis = pad3(date.getMilliseconds());

  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absMinutes = Math.abs(offsetMinutes);
  const offsetHours = pad2(Math.floor(absMinutes / 60));
  const offsetMins = pad2(absMinutes % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${millis}${sign}${offsetHours}:${offsetMins}`;
}

export function formatPromptLogBlock(input: PromptLogBlockInput): string {
  const ts = input.timestamp ?? formatLocalTimestamp();
  const header = [
    `ts=${ts}`,
    `stage=${input.stage}`,
    `agent=${input.agentName ?? "default"}`,
    `backend=${input.backend ?? "default"}`,
    `model=${input.model ?? "default"}`,
  ].join(" ");

  return `${header}\n${input.kind}_prompt_begin\n${input.prompt}\n${input.kind}_prompt_end\n\n`;
}

function appendPromptLog(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent: AgentDefinition | undefined,
  kind: PromptLogKind
): void {
  try {
    const logDir = dirname(config.coordinatorDbPath);
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, "agent-prompts.log");
    if (kind === "stage") {
      const ts = formatLocalTimestamp();
      const header = [
        `ts=${ts}`,
        `stage=${stage}`,
        `agent=${agent?.name ?? "default"}`,
        `backend=${agent?.backend ?? "default"}`,
        `model=${agent?.model ?? "default"}`,
      ].join(" ");
      const hash = createHash("sha256").update(prompt).digest("hex").slice(0, 12);
      const lines = prompt.split(/\r?\n/).length;
      const preview = prompt.replace(/\s+/g, " ").slice(0, 180);
      appendFileSync(
        logPath,
        `${header}\nstage_prompt_summary hash=${hash} chars=${prompt.length} lines=${lines} preview=${JSON.stringify(preview)}\n\n`,
        "utf8"
      );
    } else {
      appendFileSync(logPath, formatPromptLogBlock({
        stage,
        prompt,
        agentName: agent?.name,
        backend: agent?.backend,
        model: agent?.model ?? undefined,
        kind,
      }), "utf8");
    }
  } catch {
    // Logging should never break agent execution.
  }
}

function summarizeProcessOutput(output: string, maxChars = 1500): string {
  if (output.length <= maxChars) return output;
  const headChars = Math.floor(maxChars * 0.55);
  const tailChars = maxChars - headChars;
  const omitted = output.length - maxChars;
  return `${output.slice(0, headChars)}\n\n...[truncated ${omitted} chars]...\n\n${output.slice(-tailChars)}`;
}

export function appendSignalParseFailureLog(input: {
  config: AppConfig;
  stage: PipelineStage;
  agent?: AgentDefinition;
  issueNumber: number;
  reason: string;
  rawOutput: string;
  extractedPayload: string;
}): void {
  try {
    const ts = formatLocalTimestamp();
    const logDir = dirname(input.config.coordinatorDbPath);
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, "signal-failures.log");
    const header = [
      `ts=${ts}`,
      `issue=${input.issueNumber}`,
      `stage=${input.stage}`,
      `agent=${input.agent?.name ?? "default"}`,
      `backend=${input.agent?.backend ?? "default"}`,
      `model=${input.agent?.model ?? "default"}`,
      `reason=${JSON.stringify(input.reason)}`,
    ].join(" ");

    const block = [
      header,
      "extracted_payload_begin",
      input.extractedPayload,
      "extracted_payload_end",
      "raw_output_begin",
      input.rawOutput,
      "raw_output_end",
      "",
    ].join("\n");

    appendFileSync(logPath, block, "utf8");
  } catch {
    // Logging must never break the agent path.
  }
}

function appendFailureLog(input: {
  config: AppConfig;
  stage: PipelineStage;
  agent?: AgentDefinition;
  command: string;
  shell: string;
  exitCode?: number | null;
  reason: string;
  stdout: string;
  stderr: string;
}): void {
  try {
    const ts = formatLocalTimestamp();
    const logDir = dirname(input.config.coordinatorDbPath);
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, "agent-failures.log");
    const header = [
      `ts=${ts}`,
      `stage=${input.stage}`,
      `agent=${input.agent?.name ?? "default"}`,
      `backend=${input.agent?.backend ?? "default"}`,
      `model=${input.agent?.model ?? "default"}`,
      `shell=${input.shell}`,
      `exit_code=${input.exitCode ?? "unknown"}`,
      `reason=${input.reason}`,
      `command=${input.command}`,
    ].join(" ");

    const block = [
      header,
      "stdout_begin",
      input.stdout,
      "stdout_end",
      "stderr_begin",
      input.stderr,
      "stderr_end",
      "",
    ].join("\n");

    appendFileSync(logPath, block, "utf8");
  } catch {
    // Failure logging must never interrupt the agent run path.
  }
}

export function normalizeSkillsForBackend(
  skillPaths: string[],
  backend: AgentDefinition["backend"],
  remapPath: (skillPath: string, backend: AgentDefinition["backend"]) => string | null = remapSkillPathForBackend
): string[] {
  return skillPaths
    .map((path) => remapPath(path, backend))
    .filter((path): path is string => Boolean(path))
    .filter((path) => {
    if (path.includes("/.claude/")) return backend === "claude";
    if (path.includes("/.codex/")) return backend === "codex";
    if (path.includes("/.opencode/")) return backend === "opencode";
    return true;
  });
}

function remapSkillPathForBackend(
  skillPath: string,
  backend: AgentDefinition["backend"]
): string | null {
  if ((backend !== "codex" && backend !== "opencode") || !skillPath.includes("/.claude/")) {
    return skillPath;
  }

  const skillName = extractSkillName(skillPath);
  if (!skillName) return null;

  // Prefer backend-specific plugin-cache superpowers if a same-name skill exists.
  return findBackendSuperpowersSkill(skillName, backend);
}

function extractSkillName(skillPath: string): string | null {
  const m = skillPath.match(/\/skills\/([^/]+)\/SKILL\.md$/);
  return m?.[1] ?? null;
}

function skillInvocationFromPath(skillPath: string): string | null {
  const skillName = extractSkillName(skillPath);
  if (!skillName) return null;
  return `/${skillName}`;
}

export function skillInvocationFromPathForTest(skillPath: string): string | null {
  return skillInvocationFromPath(skillPath);
}

function findBackendSuperpowersSkill(skillName: string, backend: "codex" | "opencode"): string | null {
  const home = process.env.HOME;
  if (!home) return null;

  const userSkill = join(home, `.${backend}`, "skills", skillName, "SKILL.md");
  if (existsSync(userSkill)) return userSkill;

  const superpowersRoot = join(home, `.${backend}`, "plugins", "cache", "openai-curated", "superpowers");
  if (!existsSync(superpowersRoot)) return null;

  try {
    const versions = readdirSync(superpowersRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse();

    for (const version of versions) {
      const candidate = join(superpowersRoot, version, "skills", skillName, "SKILL.md");
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    return null;
  }

  return null;
}

export function formatSkillDecisionLog(input: {
  selectedSkill: string | null;
  reason: SkillSelectionReason;
  stage: PipelineStage;
  fallback: boolean;
  sessionId?: string;
}): string {
  return `skill_selected=${input.selectedSkill ?? "none"} reason=${input.reason} stage=${input.stage} fallback=${input.fallback} session=${input.sessionId ?? "none"}`;
}

export function buildFinalPromptForTest(input: {
  selectedSkillPath?: string | null;
  selectedSkillContent?: string;
  selectedSkills?: Array<{ path: string; content: string }>;
  agentPrompt?: string | null;
  basePrompt: string;
}): string {
  const parts: string[] = [];
  for (const skill of input.selectedSkills ?? []) {
    parts.push(`--- skill: ${skill.path} ---\n${skill.content}`);
  }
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
  const normalizedSkills = normalizeSkillsForBackend(agent?.skills ?? [], agent?.backend ?? "codex");
  const requiredStageSkill = requiredPipelineSkillPath(stage, options?.skillsDir);

  const selection = selectSkillForRun({
    stage,
    agentSkills: normalizedSkills,
    stageDefaultSkill: options?.stageDefaultSkill,
    requiredStageSkill,
    manualOverrideSkill: options?.manualOverrideSkill,
    isReadable: safeReadable,
  });

  for (const selectedSkill of selection.selectedSkills) {
    const invocation = skillInvocationFromPath(selectedSkill);
    if (invocation) {
      // Prefer slash-skill invocation to keep prompts small and let backend-native
      // skill resolution handle loading.
      parts.push(invocation);
    } else {
      try {
        const content = readFileSync(selectedSkill, "utf8");
        parts.push(`--- skill: ${selectedSkill} ---\n${content}`);
      } catch {
        // Should not happen due to pre-check, but stay resilient.
      }
    }
  }

  if (agent?.prompt) {
    parts.push(agent.prompt);
  }

  parts.push(basePrompt);
  return { finalPrompt: parts.join("\n\n"), selection };
}

function isPipelineSkillStage(stage: PipelineStage): boolean {
  return stage === "brainstorm" || stage === "dev" || stage === "plan" || stage === "review" || stage === "fix";
}

function requiredPipelineSkillNames(stage: PipelineStage): string[] {
  if (stage === "brainstorm") return ["brainstorming-pipeline"];
  if (stage === "dev") return ["test-driven-development-pipeline", "finishing-a-development-branch-pipeline"];
  if (stage === "plan") return ["writing-plans-pipeline"];
  if (stage === "review") return ["requesting-code-review-pipeline"];
  if (stage === "fix") return ["receiving-code-review-pipeline", "systematic-debugging-pipeline"];
  return [];
}

function requiredPipelineSkillPath(stage: PipelineStage, skillsDir = join(process.cwd(), "skills")): string[] {
  return requiredPipelineSkillNames(stage).map((requiredName) => join(skillsDir, requiredName, "SKILL.md"));
}

function buildMissingPipelineSkillSignalOutput(stage: PipelineStage, stageDefaultSkill?: string | null, skillsDir?: string): string {
  const fallbackPaths = requiredPipelineSkillPath(stage, skillsDir);
  const missingSkills = [stageDefaultSkill, ...fallbackPaths].filter((v): v is string => Boolean(v));
  const summary = `Missing required pipeline skill for ${stage}. Open the Skills page, install the missing skill, then retry.`;

  const signal = {
    type: "BLOCKED",
    summary,
    detailsUrl: "potts://skills",
    code: "missing_pipeline_skills",
    action: "open_skills_page",
    missingSkills,
  } as const;

  return `\`\`\`signal\n${JSON.stringify(signal, null, 2)}\n\`\`\``;
}

export function buildMissingPipelineSkillSignalOutputForTest(stage: PipelineStage, stageDefaultSkill?: string | null): string {
  return buildMissingPipelineSkillSignalOutput(stage, stageDefaultSkill);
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

  appendPromptLog(config, stage, prompt, agent, "stage");

  const built = buildPrompt(prompt, stage, agent, options);
  const finalPrompt = built.finalPrompt;
  appendPromptLog(config, stage, finalPrompt, agent, "final");
  onChunk?.(`${formatSkillDecisionLog({
    selectedSkill: built.selection.selectedSkill,
    reason: built.selection.reason,
    stage,
    fallback: built.selection.fallback,
    sessionId: options?.sessionId,
  })}\n`);
  onChunk?.(
    `run_meta backend=${agent?.backend ?? "default"} protocol=${options?.outputProtocol ?? "envelope"} session_mode=${options?.sessionMode ?? "resume"} has_session=${options?.sessionId ? "true" : "false"}\n`
  );

  if (isPipelineSkillStage(stage) && !built.selection.selectedSkill) {
    const blockedOutput = buildMissingPipelineSkillSignalOutput(stage, options?.stageDefaultSkill ?? null, options?.skillsDir);
    onChunk?.(`pipeline_preflight=blocked code=missing_pipeline_skills stage=${stage}\n`);
    return {
      result: Promise.resolve(blockedOutput),
      abort: () => {
        // No child process was started.
      }
    };
  }

  const shell = process.env.SHELL || "/bin/zsh";
  const schemaPath = ensureSignalSchemaFile(config);

  let child: ReturnType<typeof spawn> | null = null;
  let aborted = false;

  const runOnce = ({ commandToRun, sessionId }: { commandToRun: string; sessionId?: string }): Promise<string> => new Promise<string>((resolve, reject) => {
    child = spawn(commandToRun, {
      cwd: config.workspacePath,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        AGENT_PROMPT: finalPrompt,
        AGENT_SESSION_ID: sessionId ?? "",
        POTTS_SIGNAL_JSON_SCHEMA,
        POTTS_SIGNAL_SCHEMA_PATH: schemaPath,
      }
    });

    let stdout = "";
    let stderr = "";
    let combinedOutput = "";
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
      child.stdout.on("data", (chunk) => {
        const s = chunk.toString();
        stdout += s;
        combinedOutput += s;
        onChunk?.(s);
        resetIdleTimeout();
      });
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk) => {
        const s = chunk.toString();
        stderr += s;
        combinedOutput += s;
        onChunk?.(s);
        resetIdleTimeout();
      });
    }

    child.on("error", (error) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);
      appendFailureLog({
        config,
        stage,
        agent,
        command: commandToRun,
        shell,
        exitCode: null,
        reason: "spawn_error",
        stdout,
        stderr: `${stderr}${stderr ? "\n" : ""}${error.message}`,
      });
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
        const output = stderr || stdout;
        appendFailureLog({
          config,
          stage,
          agent,
          command: commandToRun,
          shell,
          exitCode: code,
          reason: "hard_timeout",
          stdout,
          stderr,
        });
        const excerpt = output ? summarizeProcessOutput(output, 1500) : "";
        reject(new Error(`agent process timed out after ${config.agentTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (idleTimedOut) {
        const output = stderr || stdout;
        appendFailureLog({
          config,
          stage,
          agent,
          command: commandToRun,
          shell,
          exitCode: code,
          reason: "idle_timeout",
          stdout,
          stderr,
        });
        const excerpt = output ? summarizeProcessOutput(output, 1500) : "";
        reject(new Error(`agent process idle timed out after ${config.agentIdleTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (code === 0) {
        resolve(combinedOutput || stdout || stderr);
        return;
      }

      const output = stderr || stdout;
      appendFailureLog({
        config,
        stage,
        agent,
        command: commandToRun,
        shell,
        exitCode: code,
        reason: "non_zero_exit",
        stdout,
        stderr,
      });
      const logPath = join(dirname(config.coordinatorDbPath), "agent-failures.log");
      reject(new Error(`agent process failed with exit code ${code}; see ${logPath}; recent output:\n${summarizeProcessOutput(output, 1500)}`));
    });
  });

  const result = (async () => {
    const commandWithSession = applySessionArgs(command, agent, options?.sessionId, options?.sessionMode ?? "resume");
    const commandWithStructuredOutput = applyNativeStructuredOutputArgs(commandWithSession, agent, options?.outputProtocol);
    try {
      const output = await runOnce({ commandToRun: commandWithStructuredOutput, sessionId: options?.sessionId });
      if (agent?.backend === "opencode" && options?.sessionId && !output.trim()) {
        onChunk?.("session_recovery=empty_output_retry_without_session\n");
        const fallbackCommand = applyNativeStructuredOutputArgs(command, agent, options?.outputProtocol);
        return runOnce({ commandToRun: fallbackCommand, sessionId: undefined });
      }
      return output;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!shouldRetryWithoutSession(message, agent?.backend, options?.sessionId)) {
        throw error;
      }
      onChunk?.("session_recovery=retry_without_session\n");
      const fallbackCommand = applyNativeStructuredOutputArgs(command, agent, options?.outputProtocol);
      return runOnce({ commandToRun: fallbackCommand, sessionId: undefined });
    }
  })();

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
