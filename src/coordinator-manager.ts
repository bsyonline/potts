import type { AppConfig } from "./config.js";
import { Coordinator } from "./coordinator.js";
import { TaskStore } from "./storage/task-store.js";

export interface ProjectConfig extends AppConfig {
  id: string;
  name: string;
}

interface ProjectEntry {
  config: ProjectConfig;
  coordinator: Coordinator;
  running: boolean;
  manualBusy: boolean;
  intervalId?: ReturnType<typeof setInterval>;
}

export class CoordinatorManager {
  private readonly entries: Map<string, ProjectEntry> = new Map();

  constructor(configs: ProjectConfig[]) {
    for (const config of configs) {
      const coordinator = new Coordinator(config);
      this.entries.set(config.id, {
        config,
        coordinator,
        running: false,
        manualBusy: false,
      });
    }
  }

  startProject(projectId: string): void {
    const entry = this.entries.get(projectId);
    if (!entry) throw new Error(`Project ${projectId} not found`);
    if (entry.running) return;
    if (entry.manualBusy) throw new Error(`Cannot start project while a manual step is running`);

    entry.running = true;
    entry.intervalId = setInterval(() => {
      entry.coordinator.tick().catch((error) => {
        console.error(`coordinator tick failed for project ${projectId}`, error);
      });
    }, entry.config.pollIntervalMs);
  }

  stopProject(projectId: string): void {
    const entry = this.entries.get(projectId);
    if (!entry) throw new Error(`Project ${projectId} not found`);
    if (!entry.running) return;

    entry.running = false;
    if (entry.intervalId !== undefined) {
      clearInterval(entry.intervalId);
      entry.intervalId = undefined;
    }
  }

  getTaskStore(projectId: string): TaskStore {
    const entry = this.entries.get(projectId);
    if (!entry) throw new Error(`Project ${projectId} not found`);
    return new TaskStore(entry.config.coordinatorDbPath);
  }

  async triggerManualStep(projectId: string, issueNumber: number): Promise<void> {
    const entry = this.entries.get(projectId);
    if (!entry) throw new Error(`Project ${projectId} not found`);
    if (entry.running) throw new Error(`Cannot trigger manual step while project is running`);
    entry.manualBusy = true;
    try {
      await entry.coordinator.tickForIssue(issueNumber);
    } finally {
      entry.manualBusy = false;
    }
  }
}
