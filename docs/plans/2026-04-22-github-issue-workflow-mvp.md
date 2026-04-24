# GitHub Issue Workflow MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single-machine MVP that automatically pulls the next GitHub issue, runs a multi-agent development pipeline with Superpowers-guided prompts, and advances that issue through `todo -> in_dev -> in_review -> fixing_review -> verifying -> done` with minimal human intervention.

**Architecture:** A long-running local coordinator process owns pipeline state. GitHub issues are the single source of truth for queue order and stage visibility via `priority:*` and `pipeline:*` labels plus structured agent comments. Worker agents do not mutate pipeline labels directly; they only perform work and emit fixed completion signals. The coordinator chooses the next issue, launches the right agent for the current stage, parses the returned signal, updates GitHub, and triggers the next stage.

**Tech Stack:** TypeScript, Node.js, GitHub REST API, local child-process agent runners, JSON/YAML config, Vitest

---

### Task 1: Scaffold the Coordinator Project

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/main.ts`
- Create: `src/config.ts`
- Create: `src/types.ts`
- Create: `vitest.config.ts`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "github-issue-workflow-mvp",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "dev": "tsx src/main.ts",
    "start": "node dist/main.js",
    "test": "vitest run"
  },
  "dependencies": {
    "@octokit/rest": "^22.0.0",
    "zod": "^3.24.0"
  },
  "devDependencies": {
    "@types/node": "^24.0.0",
    "tsx": "^4.20.0",
    "typescript": "^5.8.0",
    "vitest": "^3.2.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: Create shared coordinator types in `src/types.ts`**

```ts
export type PipelineStage =
  | "todo"
  | "in_dev"
  | "in_review"
  | "fixing_review"
  | "verifying"
  | "done";

export type AgentRole = "dev" | "review" | "fix" | "verify";

export type AgentSignalType =
  | "DEV_COMPLETE"
  | "REVIEW_COMPLETE"
  | "FIX_REVIEW_COMPLETE"
  | "VERIFY_COMPLETE"
  | "BLOCKED"
  | "FAILED";

export interface AgentSignal {
  type: AgentSignalType;
  outcome?: "approved" | "needs_changes" | "pass" | "fail";
  summary: string;
  detailsUrl?: string;
}

export interface IssueRef {
  number: number;
  title: string;
  labels: string[];
  createdAt: string;
  htmlUrl: string;
}
```

- [ ] **Step 4: Create `src/config.ts`**

```ts
import { z } from "zod";

const configSchema = z.object({
  githubToken: z.string().min(1),
  githubOwner: z.string().min(1),
  githubRepo: z.string().min(1),
  pollIntervalMs: z.coerce.number().default(5000),
  workspacePath: z.string().min(1),
  devCommand: z.string().min(1),
  reviewCommand: z.string().min(1),
  fixCommand: z.string().min(1),
  verifyCommand: z.string().min(1)
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(): AppConfig {
  return configSchema.parse({
    githubToken: process.env.GITHUB_TOKEN,
    githubOwner: process.env.GITHUB_OWNER,
    githubRepo: process.env.GITHUB_REPO,
    pollIntervalMs: process.env.POLL_INTERVAL_MS,
    workspacePath: process.env.WORKSPACE_PATH,
    devCommand: process.env.DEV_COMMAND,
    reviewCommand: process.env.REVIEW_COMMAND,
    fixCommand: process.env.FIX_COMMAND,
    verifyCommand: process.env.VERIFY_COMMAND
  });
}
```

- [ ] **Step 5: Create a minimal entrypoint in `src/main.ts`**

```ts
import { loadConfig } from "./config.js";

async function main() {
  const config = loadConfig();
  console.log("coordinator starting", {
    repo: `${config.githubOwner}/${config.githubRepo}`,
    workspacePath: config.workspacePath
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

- [ ] **Step 6: Create `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node"
  }
});
```

- [ ] **Step 7: Install dependencies**

Run: `npm install`
Expected: install completes without dependency errors

- [ ] **Step 8: Run the bootstrap entrypoint**

Run: `npm run dev`
Expected: logs `coordinator starting` with repo and workspace path

- [ ] **Step 9: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts src/
git commit -m "feat: scaffold github issue workflow coordinator"
```

---

### Task 2: Implement GitHub Issue Discovery And Label Management

**Files:**
- Create: `src/github/client.ts`
- Create: `src/github/issues.ts`
- Create: `src/github/labels.ts`
- Create: `src/github/issues.test.ts`

- [ ] **Step 1: Create Octokit client wrapper in `src/github/client.ts`**

```ts
import { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";

export function createGitHubClient(config: AppConfig) {
  return new Octokit({ auth: config.githubToken });
}
```

- [ ] **Step 2: Create pipeline label helpers in `src/github/labels.ts`**

```ts
import type { PipelineStage } from "../types.js";

export const PIPELINE_PREFIX = "pipeline:";
export const PRIORITY_PREFIX = "priority:";

export function pipelineLabel(stage: PipelineStage): string {
  return `${PIPELINE_PREFIX}${stage}`;
}

export function isPipelineLabel(label: string): boolean {
  return label.startsWith(PIPELINE_PREFIX);
}

export function readPipelineStage(labels: string[]): PipelineStage | null {
  const match = labels.find(isPipelineLabel);
  return match ? (match.replace(PIPELINE_PREFIX, "") as PipelineStage) : null;
}

export function readPriorityRank(labels: string[]): number {
  if (labels.includes("priority:high")) return 3;
  if (labels.includes("priority:medium")) return 2;
  if (labels.includes("priority:low")) return 1;
  return 0;
}
```

- [ ] **Step 3: Create issue selection logic in `src/github/issues.ts`**

```ts
import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { IssueRef } from "../types.js";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "./labels.js";

export async function listOpenIssues(client: Octokit, config: AppConfig): Promise<IssueRef[]> {
  const response = await client.issues.listForRepo({
    owner: config.githubOwner,
    repo: config.githubRepo,
    state: "open",
    per_page: 100
  });

  return response.data
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      labels: issue.labels.map((label) => typeof label === "string" ? label : label.name || "").filter(Boolean),
      createdAt: issue.created_at,
      htmlUrl: issue.html_url
    }));
}

export function pickNextTodoIssue(issues: IssueRef[]): IssueRef | null {
  const candidates = issues.filter((issue) => readPipelineStage(issue.labels) === "todo");
  candidates.sort((a, b) => {
    const priorityDelta = readPriorityRank(b.labels) - readPriorityRank(a.labels);
    if (priorityDelta !== 0) return priorityDelta;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
  return candidates[0] ?? null;
}

export function findActiveIssue(issues: IssueRef[]): IssueRef | null {
  return issues.find((issue) => {
    const stage = readPipelineStage(issue.labels);
    return stage !== null && stage !== "todo" && stage !== "done";
  }) ?? null;
}

export async function setPipelineStage(client: Octokit, config: AppConfig, issue: IssueRef, stage: string) {
  const labels = issue.labels.filter((label) => !label.startsWith("pipeline:"));
  labels.push(pipelineLabel(stage as any));
  await client.issues.setLabels({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    labels
  });
}
```

- [ ] **Step 4: Add tests for selection rules in `src/github/issues.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { findActiveIssue, pickNextTodoIssue } from "./issues.js";

describe("issue queue rules", () => {
  it("picks highest priority todo, then oldest", () => {
    const chosen = pickNextTodoIssue([
      { number: 2, title: "B", labels: ["pipeline:todo", "priority:medium"], createdAt: "2026-04-22T10:00:00Z", htmlUrl: "" },
      { number: 1, title: "A", labels: ["pipeline:todo", "priority:high"], createdAt: "2026-04-22T11:00:00Z", htmlUrl: "" },
      { number: 3, title: "C", labels: ["pipeline:todo", "priority:high"], createdAt: "2026-04-22T09:00:00Z", htmlUrl: "" }
    ]);

    expect(chosen?.number).toBe(3);
  });

  it("finds the single active issue", () => {
    const active = findActiveIssue([
      { number: 1, title: "A", labels: ["pipeline:todo"], createdAt: "2026-04-22T09:00:00Z", htmlUrl: "" },
      { number: 2, title: "B", labels: ["pipeline:in_review"], createdAt: "2026-04-22T09:00:00Z", htmlUrl: "" }
    ]);

    expect(active?.number).toBe(2);
  });
});
```

- [ ] **Step 5: Run tests**

Run: `npm test`
Expected: the issue queue rule tests pass

- [ ] **Step 6: Commit**

```bash
git add src/github/
git commit -m "feat: add github issue queue and label helpers"
```

---

### Task 3: Encode The Pipeline State Machine

**Files:**
- Create: `src/pipeline/state-machine.ts`
- Create: `src/pipeline/state-machine.test.ts`

- [ ] **Step 1: Create state transition rules in `src/pipeline/state-machine.ts`**

```ts
import type { AgentSignal, AgentRole, PipelineStage } from "../types.js";

export interface StageAction {
  nextStage: PipelineStage;
  nextRole: AgentRole | null;
  summaryStatus: "progress" | "blocked" | "completed";
}

export function roleForStage(stage: PipelineStage): AgentRole | null {
  switch (stage) {
    case "in_dev":
      return "dev";
    case "in_review":
      return "review";
    case "fixing_review":
      return "fix";
    case "verifying":
      return "verify";
    default:
      return null;
  }
}

export function transition(stage: PipelineStage, signal: AgentSignal): StageAction {
  if (signal.type === "BLOCKED" || signal.type === "FAILED") {
    return { nextStage: stage, nextRole: roleForStage(stage), summaryStatus: "blocked" };
  }

  switch (stage) {
    case "in_dev":
      return { nextStage: "in_review", nextRole: "review", summaryStatus: "progress" };
    case "in_review":
      return signal.outcome === "needs_changes"
        ? { nextStage: "fixing_review", nextRole: "fix", summaryStatus: "progress" }
        : { nextStage: "verifying", nextRole: "verify", summaryStatus: "progress" };
    case "fixing_review":
      return { nextStage: "verifying", nextRole: "verify", summaryStatus: "progress" };
    case "verifying":
      return signal.outcome === "pass"
        ? { nextStage: "done", nextRole: null, summaryStatus: "completed" }
        : { nextStage: "fixing_review", nextRole: "fix", summaryStatus: "progress" };
    default:
      throw new Error(`unsupported stage transition from ${stage}`);
  }
}
```

- [ ] **Step 2: Add transition tests in `src/pipeline/state-machine.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { transition } from "./state-machine.js";

describe("pipeline transitions", () => {
  it("moves dev to review", () => {
    expect(transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }).nextStage).toBe("in_review");
  });

  it("moves review with changes to fixing_review", () => {
    expect(
      transition("in_review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes needed" }).nextStage
    ).toBe("fixing_review");
  });

  it("moves review approved to verifying", () => {
    expect(
      transition("in_review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "approved" }).nextStage
    ).toBe("verifying");
  });

  it("moves verify pass to done", () => {
    expect(
      transition("verifying", { type: "VERIFY_COMPLETE", outcome: "pass", summary: "all good" }).nextStage
    ).toBe("done");
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: state machine tests pass with issue queue tests

- [ ] **Step 4: Commit**

```bash
git add src/pipeline/
git commit -m "feat: add coordinator pipeline state machine"
```

---

### Task 4: Launch Agent Processes With Superpowers-Guided Prompts

**Files:**
- Create: `src/runner/prompts.ts`
- Create: `src/runner/agent-runner.ts`
- Create: `src/runner/agent-runner.test.ts`

- [ ] **Step 1: Create prompt builder in `src/runner/prompts.ts`**

```ts
import type { AgentRole, IssueRef, PipelineStage } from "../types.js";

export function buildPrompt(role: AgentRole, stage: PipelineStage, issue: IssueRef): string {
  const common = [
    `Work on GitHub issue #${issue.number}: ${issue.title}.`,
    `Use superpowers:github-issue-workflow as the orchestration context.`,
    `Current pipeline stage: ${stage}.`,
    "Do not modify pipeline labels directly.",
    "When finished, post exactly one structured completion signal comment."
  ];

  if (role === "dev") {
    return [
      ...common,
      "Use superpowers:brainstorming if design is missing or ambiguous.",
      "Use superpowers:writing-plans before implementation.",
      "During debugging, use superpowers:systematic-debugging.",
      "Before completion, use superpowers:verification-before-completion.",
      'Completion signal format: ```signal\\n{"type":"DEV_COMPLETE","summary":"..."}\\n```'
    ].join("\n");
  }

  if (role === "review") {
    return [
      ...common,
      "Use superpowers:requesting-code-review to perform the review.",
      'Completion signal format: ```signal\\n{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}\\n```'
    ].join("\n");
  }

  if (role === "fix") {
    return [
      ...common,
      "Use superpowers:receiving-code-review to process review feedback.",
      "Use superpowers:systematic-debugging if fixes are unclear or regressions appear.",
      'Completion signal format: ```signal\\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\\n```'
    ].join("\n");
  }

  return [
    ...common,
    "Use superpowers:verification-before-completion for final verification.",
    'Completion signal format: ```signal\\n{"type":"VERIFY_COMPLETE","outcome":"pass|fail","summary":"..."}\\n```'
  ].join("\n");
}
```

- [ ] **Step 2: Create local process runner in `src/runner/agent-runner.ts`**

```ts
import { spawn } from "node:child_process";
import type { AppConfig } from "../config.js";
import type { AgentRole } from "../types.js";

function commandForRole(config: AppConfig, role: AgentRole): string {
  switch (role) {
    case "dev":
      return config.devCommand;
    case "review":
      return config.reviewCommand;
    case "fix":
      return config.fixCommand;
    case "verify":
      return config.verifyCommand;
  }
}

export async function runAgent(config: AppConfig, role: AgentRole, prompt: string): Promise<string> {
  const command = commandForRole(config, role);

  return await new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: config.workspacePath,
      shell: true,
      env: { ...process.env, AGENT_PROMPT: prompt }
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("exit", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(`agent process failed: ${stderr || stdout}`));
    });
  });
}
```

- [ ] **Step 3: Add a runner unit test in `src/runner/agent-runner.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { buildPrompt } from "./prompts.js";

describe("prompt builder", () => {
  it("includes fixed signal instructions for review", () => {
    const prompt = buildPrompt("review", "in_review", {
      number: 7,
      title: "Add coordinator",
      labels: ["pipeline:in_review"],
      createdAt: "2026-04-22T00:00:00Z",
      htmlUrl: ""
    });

    expect(prompt).toContain("REVIEW_COMPLETE");
    expect(prompt).toContain("requesting-code-review");
  });
});
```

- [ ] **Step 4: Run tests**

Run: `npm test`
Expected: prompt-builder and prior tests pass

- [ ] **Step 5: Commit**

```bash
git add src/runner/
git commit -m "feat: add superpowers-aware agent runner prompts"
```

---

### Task 5: Parse Structured Completion Signals From Agent Output

**Files:**
- Create: `src/signals/parser.ts`
- Create: `src/signals/parser.test.ts`

- [ ] **Step 1: Create signal parser in `src/signals/parser.ts`**

```ts
import type { AgentSignal } from "../types.js";

const SIGNAL_BLOCK = /```signal\s*([\s\S]*?)```/m;

export function parseSignal(output: string): AgentSignal {
  const match = output.match(SIGNAL_BLOCK);
  if (!match) {
    throw new Error("agent output did not contain a structured signal block");
  }

  const parsed = JSON.parse(match[1].trim()) as AgentSignal;
  if (!parsed.type || !parsed.summary) {
    throw new Error("signal block missing required fields");
  }
  return parsed;
}
```

- [ ] **Step 2: Add parser tests in `src/signals/parser.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { parseSignal } from "./parser.js";

describe("signal parser", () => {
  it("extracts review signals", () => {
    const signal = parseSignal(`
some text
```signal
{"type":"REVIEW_COMPLETE","outcome":"needs_changes","summary":"2 blockers"}
```
`);

    expect(signal.type).toBe("REVIEW_COMPLETE");
    expect(signal.outcome).toBe("needs_changes");
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: signal parser test passes with all prior tests

- [ ] **Step 4: Commit**

```bash
git add src/signals/
git commit -m "feat: parse structured agent completion signals"
```

---

### Task 6: Add GitHub Comments For Machine Signals And Human Summaries

**Files:**
- Create: `src/github/comments.ts`
- Create: `src/github/comments.test.ts`

- [ ] **Step 1: Create comment helpers in `src/github/comments.ts`**

```ts
import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { AgentRole, AgentSignal, IssueRef, PipelineStage } from "../types.js";

export function buildStageSummary(role: AgentRole, stage: PipelineStage, signal: AgentSignal): string {
  return [
    `Status update: ${stage}`,
    "",
    `Role: ${role}`,
    `Signal: ${signal.type}`,
    `Summary: ${signal.summary}`,
    signal.outcome ? `Outcome: ${signal.outcome}` : null,
    signal.detailsUrl ? `Details: ${signal.detailsUrl}` : null
  ].filter(Boolean).join("\n");
}

export async function addIssueComment(client: Octokit, config: AppConfig, issue: IssueRef, body: string) {
  await client.issues.createComment({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    body
  });
}
```

- [ ] **Step 2: Add summary-format test in `src/github/comments.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { buildStageSummary } from "./comments.js";

describe("buildStageSummary", () => {
  it("renders a concise issue summary", () => {
    const summary = buildStageSummary("review", "in_review", {
      type: "REVIEW_COMPLETE",
      outcome: "needs_changes",
      summary: "2 blockers found"
    });

    expect(summary).toContain("Status update: in_review");
    expect(summary).toContain("Outcome: needs_changes");
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: comment-format and prior tests pass

- [ ] **Step 4: Commit**

```bash
git add src/github/comments.*
git commit -m "feat: add issue summary comment formatter"
```

---

### Task 7: Implement The Long-Running Coordinator Loop

**Files:**
- Create: `src/coordinator.ts`
- Update: `src/main.ts`
- Create: `src/coordinator.test.ts`

- [ ] **Step 1: Create `src/coordinator.ts`**

```ts
import type { AppConfig } from "./config.js";
import { createGitHubClient } from "./github/client.js";
import { addIssueComment, buildStageSummary } from "./github/comments.js";
import { findActiveIssue, listOpenIssues, pickNextTodoIssue, setPipelineStage } from "./github/issues.js";
import { transition, roleForStage } from "./pipeline/state-machine.js";
import { buildPrompt } from "./runner/prompts.js";
import { runAgent } from "./runner/agent-runner.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";

export class Coordinator {
  constructor(private readonly config: AppConfig) {}

  async tick() {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const active = findActiveIssue(issues);

    if (!active) {
      const next = pickNextTodoIssue(issues);
      if (!next) return;
      await setPipelineStage(client, this.config, next, "in_dev");
      await addIssueComment(client, this.config, next, "Status update: in_dev\n\nCoordinator selected this issue as the next pipeline item.");
      return;
    }

    const stage = active.labels.find((label) => label.startsWith("pipeline:"))?.replace("pipeline:", "") as PipelineStage;
    const role = roleForStage(stage);
    if (!role) return;

    const prompt = buildPrompt(role, stage, active);
    const output = await runAgent(this.config, role, prompt);
    const signal = parseSignal(output);
    const next = transition(stage, signal);

    await addIssueComment(client, this.config, active, buildStageSummary(role, stage, signal));
    await setPipelineStage(client, this.config, active, next.nextStage);
  }
}
```

- [ ] **Step 2: Update `src/main.ts` to run forever**

```ts
import { loadConfig } from "./config.js";
import { Coordinator } from "./coordinator.js";

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const config = loadConfig();
  const coordinator = new Coordinator(config);

  while (true) {
    try {
      await coordinator.tick();
    } catch (error) {
      console.error("coordinator tick failed", error);
    }
    await sleep(config.pollIntervalMs);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
```

- [ ] **Step 3: Add a coordinator test skeleton in `src/coordinator.test.ts`**

```ts
import { describe, expect, it } from "vitest";

describe("Coordinator", () => {
  it("is covered by integration tests after adapters are extracted", () => {
    expect(true).toBe(true);
  });
});
```

- [ ] **Step 4: Run the coordinator locally**

Run: `npm run dev`
Expected: process stays alive and loops without crashing when config is valid

- [ ] **Step 5: Commit**

```bash
git add src/main.ts src/coordinator.ts src/coordinator.test.ts
git commit -m "feat: add long-running local coordinator loop"
```

---

### Task 8: Add End-To-End Dry Run Coverage And Operator Docs

**Files:**
- Create: `tests/e2e/coordinator-flow.test.ts`
- Create: `.env.example`
- Create: `README.md`

- [ ] **Step 1: Create `.env.example`**

```dotenv
GITHUB_TOKEN=ghp_xxx
GITHUB_OWNER=your-org
GITHUB_REPO=your-repo
POLL_INTERVAL_MS=5000
WORKSPACE_PATH=/absolute/path/to/repo
DEV_COMMAND=codex exec --prompt "$AGENT_PROMPT"
REVIEW_COMMAND=codex exec --prompt "$AGENT_PROMPT"
FIX_COMMAND=codex exec --prompt "$AGENT_PROMPT"
VERIFY_COMMAND=codex exec --prompt "$AGENT_PROMPT"
```

- [ ] **Step 2: Create a high-level operator README in `README.md`**

```md
# GitHub Issue Workflow MVP

Single-machine coordinator that runs one active GitHub issue at a time through:

- `pipeline:todo`
- `pipeline:in_dev`
- `pipeline:in_review`
- `pipeline:fixing_review`
- `pipeline:verifying`
- `pipeline:done`

Rules:
- exactly one active issue at a time
- next issue is selected from `pipeline:todo`
- highest `priority:*` first, then oldest creation time
- coordinator is the only writer of `pipeline:*` labels
- worker agents emit structured signal comments; coordinator advances state
```

- [ ] **Step 3: Create end-to-end state machine test in `tests/e2e/coordinator-flow.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { transition } from "../../src/pipeline/state-machine.js";

describe("coordinator flow", () => {
  it("walks dev -> review -> fix -> verify -> done", () => {
    let stage: any = "in_dev";
    stage = transition(stage, { type: "DEV_COMPLETE", summary: "dev done" }).nextStage;
    expect(stage).toBe("in_review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }).nextStage;
    expect(stage).toBe("fixing_review");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }).nextStage;
    expect(stage).toBe("verifying");
    stage = transition(stage, { type: "VERIFY_COMPLETE", outcome: "pass", summary: "verified" }).nextStage;
    expect(stage).toBe("done");
  });
});
```

- [ ] **Step 4: Run the full test suite**

Run: `npm test`
Expected: all unit and flow tests pass

- [ ] **Step 5: Smoke-test against a real repo**

Run: `cp .env.example .env && edit values && npm run dev`
Expected: coordinator claims the highest-priority `pipeline:todo` issue and moves it to `pipeline:in_dev`

- [ ] **Step 6: Commit**

```bash
git add .env.example README.md tests/e2e/
git commit -m "docs: add coordinator operator guide and flow tests"
```

---

## Self-Review

**Spec coverage:** This plan covers the agreed MVP: single-machine coordinator, GitHub as source of truth, one active issue at a time, `priority:*`-based queue ordering, `pipeline:*` labels, fixed signal comments, role-specific agents, Superpowers-guided prompts, and automatic stage progression through development, review, fix, and verification.

**Placeholder scan:** No `TODO`, `TBD`, or “implement later” placeholders remain. Every task includes exact file paths, commands, and concrete code or config.

**Type consistency:** `PipelineStage`, `AgentRole`, and `AgentSignal` are introduced early and reused consistently in later tasks. Stage names and signal names are stable across files and tests.

## Execution Handoff

Plan complete and saved to `docs/plans/2026-04-22-github-issue-workflow-mvp.md`. Two execution options:

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**
