import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentStore } from "../src/storage/agent-store.js";

const DB_PATH = join(tmpdir(), "potts-agent-store-test.sqlite");
const LEGACY_DB_PATH = join(tmpdir(), "potts-agent-store-legacy-fk-test.sqlite");

let store: AgentStore;

beforeEach(() => {
  if (existsSync(DB_PATH)) rmSync(DB_PATH);
  store = new AgentStore(DB_PATH);
});

afterEach(() => {
  if (existsSync(DB_PATH)) rmSync(DB_PATH);
  if (existsSync(LEGACY_DB_PATH)) rmSync(LEGACY_DB_PATH);
});

describe("AgentStore — agents CRUD", () => {
  it("starts with an empty list", () => {
    expect(store.listAgents()).toEqual([]);
  });

  it("creates and retrieves an agent with backend and model", () => {
    const agent = store.createAgent({
      name: "dev-bot", role: "developer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    expect(agent.id).toBeGreaterThan(0);
    expect(agent.name).toBe("dev-bot");
    expect(agent.role).toBe("developer");
    expect(agent.backend).toBe("codex");
    expect(agent.model).toBeNull();
    expect(agent.skills).toEqual([]);

    const fetched = store.getAgent(agent.id);
    expect(fetched).not.toBeNull();
    expect(fetched!.backend).toBe("codex");
  });

  it("stores backend and model correctly", () => {
    const agent = store.createAgent({
      name: "claude-bot", role: "developer", prompt: null,
      backend: "claude", model: "claude-sonnet-4-6", skills: [],
    });
    expect(agent.backend).toBe("claude");
    expect(agent.model).toBe("claude-sonnet-4-6");
  });

  it("returns null for unknown id", () => {
    expect(store.getAgent(9999)).toBeNull();
  });

  it("lists multiple agents", () => {
    store.createAgent({ name: "a", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.createAgent({ name: "b", role: "reviewer", prompt: null, backend: "opencode", model: "gpt-4o", skills: [] });
    expect(store.listAgents()).toHaveLength(2);
  });

  it("updates agent fields including backend and model", () => {
    const agent = store.createAgent({
      name: "x", role: "developer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    const updated = store.updateAgent(agent.id, {
      name: "y", prompt: "be concise",
      backend: "claude", model: "claude-opus-4-7", skills: ["skill.md"],
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe("y");
    expect(updated!.prompt).toBe("be concise");
    expect(updated!.backend).toBe("claude");
    expect(updated!.model).toBe("claude-opus-4-7");
    expect(updated!.skills).toEqual(["skill.md"]);
    expect(updated!.role).toBe("developer");
  });

  it("updateAgent returns null for unknown id", () => {
    expect(store.updateAgent(9999, { name: "z" })).toBeNull();
  });

  it("deletes an agent", () => {
    const agent = store.createAgent({
      name: "to-delete", role: "fixer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    expect(store.deleteAgent(agent.id)).toBe(true);
    expect(store.getAgent(agent.id)).toBeNull();
  });

  it("deleteAgent returns false for unknown id", () => {
    expect(store.deleteAgent(9999)).toBe(false);
  });
});

describe("AgentStore — migration from old schema", () => {
  it("migrates a db with command column to backend/model schema", () => {
    const OLD_DB = join(tmpdir(), "potts-agent-store-migration-test.sqlite");
    if (existsSync(OLD_DB)) rmSync(OLD_DB);

    const oldDb = new DatabaseSync(OLD_DB);
    oldDb.exec(`
      CREATE TABLE agents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL UNIQUE,
        role        TEXT    NOT NULL,
        prompt      TEXT,
        command     TEXT,
        skills_json TEXT    NOT NULL DEFAULT '[]',
        created_at  TEXT    NOT NULL,
        updated_at  TEXT    NOT NULL
      );
      INSERT INTO agents (name, role, prompt, command, skills_json, created_at, updated_at)
      VALUES ('legacy', 'developer', NULL, 'my-custom-cmd', '[]', '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z');
    `);
    oldDb.close();

    const migratedStore = new AgentStore(OLD_DB);
    const agents = migratedStore.listAgents();
    expect(agents).toHaveLength(1);
    expect(agents[0].name).toBe("legacy");
    expect(agents[0].backend).toBe("codex");
    expect(agents[0].model).toBeNull();
    expect((agents[0] as unknown as Record<string, unknown>).command).toBeUndefined();

    expect(() => migratedStore.getPipelineConfig()).not.toThrow();
    expect(() => migratedStore.resolveAgent(1, "dev", "developer")).not.toThrow();

    rmSync(OLD_DB);
  });
});

describe("AgentStore — pipeline config", () => {
  it("starts with empty config", () => {
    expect(store.getPipelineConfig()).toEqual([]);
  });

  it("sets and reads stage config", () => {
    const agent = store.createAgent({ name: "r", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setPipelineConfig("review", agent.id, true);
    const cfg = store.getPipelineStageConfig("review");
    expect(cfg).not.toBeNull();
    expect(cfg!.agentId).toBe(agent.id);
    expect(cfg!.enabled).toBe(true);
  });

  it("upserts pipeline config", () => {
    const a1 = store.createAgent({ name: "r1", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    const a2 = store.createAgent({ name: "r2", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setPipelineConfig("review", a1.id);
    store.setPipelineConfig("review", a2.id, false);
    const cfg = store.getPipelineStageConfig("review");
    expect(cfg!.agentId).toBe(a2.id);
    expect(cfg!.enabled).toBe(false);
  });

  it("returns null for unconfigured stage", () => {
    expect(store.getPipelineStageConfig("dev")).toBeNull();
  });
});

describe("AgentStore — issue agent overrides", () => {
  it("starts with no override", () => {
    expect(store.getIssueAgentOverride(1, "dev")).toBeNull();
  });

  it("sets and reads override", () => {
    const agent = store.createAgent({ name: "d", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(42, "dev", agent.id);
    const ov = store.getIssueAgentOverride(42, "dev");
    expect(ov).not.toBeNull();
    expect(ov!.agentId).toBe(agent.id);
    expect(ov!.issueNumber).toBe(42);
    expect(ov!.stage).toBe("dev");
  });

  it("lists overrides for one issue", () => {
    const dev = store.createAgent({ name: "d", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const review = store.createAgent({ name: "r", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(42, "dev", dev.id);
    store.setIssueAgentOverride(42, "review", review.id);
    store.setIssueAgentOverride(99, "dev", dev.id);

    expect(store.listIssueAgentOverrides(42)).toEqual([
      { issueNumber: 42, stage: "dev", agentId: dev.id },
      { issueNumber: 42, stage: "review", agentId: review.id },
    ]);
  });

  it("upserts override", () => {
    const a1 = store.createAgent({ name: "d1", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const a2 = store.createAgent({ name: "d2", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(1, "dev", a1.id);
    store.setIssueAgentOverride(1, "dev", a2.id);
    expect(store.getIssueAgentOverride(1, "dev")!.agentId).toBe(a2.id);
  });

  it("deletes override", () => {
    const agent = store.createAgent({ name: "d3", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(5, "dev", agent.id);
    expect(store.deleteIssueAgentOverride(5, "dev")).toBe(true);
    expect(store.getIssueAgentOverride(5, "dev")).toBeNull();
  });

  it("deleteIssueAgentOverride returns false when not present", () => {
    expect(store.deleteIssueAgentOverride(99, "dev")).toBe(false);
  });

  it("bindIssueContext pins dev and fix to the same agent", () => {
    const dev = store.createAgent({
      name: "dev-owner",
      role: "developer",
      prompt: null,
      backend: "codex",
      model: null,
      skills: [],
    });

    store.bindIssueContext(88, "dev", dev.id);

    expect(store.getIssueAgentOverride(88, "dev")?.agentId).toBe(dev.id);
    expect(store.getIssueAgentOverride(88, "fix")?.agentId).toBe(dev.id);
  });

  it("bindIssueContext pins review to the same reviewer agent", () => {
    const reviewer = store.createAgent({
      name: "review-owner",
      role: "reviewer",
      prompt: null,
      backend: "claude",
      model: "claude-sonnet-4-6",
      skills: [],
    });

    store.bindIssueContext(99, "review", reviewer.id);

    expect(store.getIssueAgentOverride(99, "review")?.agentId).toBe(reviewer.id);
  });

  it("repairs overrides whose foreign key points at migrated agents_old", () => {
    const db = new DatabaseSync(LEGACY_DB_PATH);
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE agents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL UNIQUE,
        role        TEXT    NOT NULL,
        prompt      TEXT,
        backend     TEXT    NOT NULL DEFAULT 'codex',
        model       TEXT,
        skills_json TEXT    NOT NULL DEFAULT '[]',
        created_at  TEXT    NOT NULL,
        updated_at  TEXT    NOT NULL
      );
      INSERT INTO agents (id, name, role, prompt, backend, model, skills_json, created_at, updated_at)
      VALUES (1, 'd', 'developer', NULL, 'codex', NULL, '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      CREATE TABLE pipeline_config (
        stage    TEXT    PRIMARY KEY,
        agent_id INTEGER REFERENCES "agents_old"(id) ON DELETE SET NULL,
        enabled  INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE issue_agent_override (
        issue_number INTEGER NOT NULL,
        stage        TEXT    NOT NULL,
        agent_id     INTEGER NOT NULL REFERENCES "agents_old"(id) ON DELETE CASCADE,
        PRIMARY KEY (issue_number, stage)
      );
      INSERT INTO pipeline_config (stage, agent_id, enabled) VALUES ('dev', 1, 1);
      INSERT INTO issue_agent_override (issue_number, stage, agent_id) VALUES (42, 'dev', 1);
    `);

    const migrated = new AgentStore(LEGACY_DB_PATH);
    const replacement = migrated.createAgent({ name: "d2", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });

    expect(migrated.getPipelineStageConfig("dev")!.agentId).toBe(1);
    expect(migrated.getIssueAgentOverride(42, "dev")!.agentId).toBe(1);
    migrated.setIssueAgentOverride(42, "dev", replacement.id);
    expect(migrated.getIssueAgentOverride(42, "dev")!.agentId).toBe(replacement.id);
  });
});

describe("AgentStore — resolveAgent", () => {
  it("returns null when no agents match", () => {
    expect(store.resolveAgent(1, "dev", "developer")).toBeNull();
  });

  it("returns first role match when no override or config", () => {
    const agent = store.createAgent({ name: "fallback", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const resolved = store.resolveAgent(1, "dev", "developer");
    expect(resolved!.id).toBe(agent.id);
  });

  it("pipeline config takes priority over role match", () => {
    store.createAgent({ name: "fallback", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const specific = store.createAgent({ name: "specific", role: "developer", prompt: null, backend: "claude", model: "claude-sonnet-4-6", skills: [] });
    store.setPipelineConfig("dev", specific.id);
    expect(store.resolveAgent(1, "dev", "developer")!.id).toBe(specific.id);
  });

  it("issue override takes priority over pipeline config", () => {
    const pipeline = store.createAgent({ name: "pipe", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const override = store.createAgent({ name: "ovr", role: "developer", prompt: null, backend: "claude", model: null, skills: [] });
    store.setPipelineConfig("dev", pipeline.id);
    store.setIssueAgentOverride(7, "dev", override.id);
    expect(store.resolveAgent(7, "dev", "developer")!.id).toBe(override.id);
  });
});

describe("AgentStore — stage default skills", () => {
  it("starts with no stage default skill", () => {
    expect(store.getAgentStageDefaultSkill(1, "dev")).toBeNull();
  });

  it("sets and reads stage default skill", () => {
    const agent = store.createAgent({
      name: "dev-stage-default",
      role: "developer",
      prompt: null,
      backend: "codex",
      model: null,
      skills: ["/a.md", "/b.md"],
    });
    store.setAgentStageDefaultSkill(agent.id, "dev", "/b.md");
    expect(store.getAgentStageDefaultSkill(agent.id, "dev")).toBe("/b.md");
  });

  it("deletes stage default skill", () => {
    const agent = store.createAgent({
      name: "dev-stage-delete",
      role: "developer",
      prompt: null,
      backend: "codex",
      model: null,
      skills: ["/a.md"],
    });
    store.setAgentStageDefaultSkill(agent.id, "dev", "/a.md");
    expect(store.deleteAgentStageDefaultSkill(agent.id, "dev")).toBe(true);
    expect(store.getAgentStageDefaultSkill(agent.id, "dev")).toBeNull();
  });
});

describe("AgentStore — issue stage session", () => {
  it("returns null when no session exists", () => {
    expect(store.getIssueStageSessionId(1, "dev", 1)).toBeNull();
  });

  it("stores and reads session id", () => {
    const agent = store.createAgent({
      name: "session-owner",
      role: "developer",
      prompt: null,
      backend: "codex",
      model: null,
      skills: [],
    });

    store.setIssueStageSessionId(7, "dev", agent.id, "sess-abc");
    expect(store.getIssueStageSessionId(7, "dev", agent.id)).toBe("sess-abc");
  });

  it("upserts session id for same issue/stage/agent", () => {
    const agent = store.createAgent({
      name: "session-owner-2",
      role: "reviewer",
      prompt: null,
      backend: "claude",
      model: null,
      skills: [],
    });

    store.setIssueStageSessionId(9, "review", agent.id, "sess-old");
    store.setIssueStageSessionId(9, "review", agent.id, "sess-new");
    expect(store.getIssueStageSessionId(9, "review", agent.id)).toBe("sess-new");
  });
});
