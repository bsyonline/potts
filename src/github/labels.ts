import type { PipelineStage } from "../types.js";

export const PIPELINE_PREFIX = "pipeline:";
export const PRIORITY_PREFIX = "priority:";

/**
 * Backward-compat alias map for old stage names stored in GitHub labels.
 * Keys are old names; values are the canonical new names.
 */
const STAGE_ALIASES: Record<string, PipelineStage> = {
  // Pre-flatten legacy names
  in_dev:        "dev",
  verifying:     "blocked",   // verify stage removed — route stuck issues to blocked
  fixing_1:      "fix",
  fixing_2:      "fix",
  fixing_3:      "fix",
  self_fixing_1: "dev",
  self_fixing_2: "dev",
  self_fixing_3: "dev",
  // Post-rename numbered suffixes
  review_1:      "review",
  review_2:      "review",
  review_3:      "review",
  fix_1:         "fix",
  fix_2:         "fix",
  fix_3:         "fix",
  self_fix_1:    "dev",
  self_fix_2:    "dev",
  self_fix_3:    "dev",
};

export function pipelineLabel(stage: PipelineStage): string {
  return `${PIPELINE_PREFIX}${stage}`;
}

export function isPipelineLabel(label: string): boolean {
  return label.startsWith(PIPELINE_PREFIX);
}

export function readPipelineStage(labels: string[]): PipelineStage | null {
  const stages = labels
    .filter(isPipelineLabel)
    .map((label) => label.slice(PIPELINE_PREFIX.length))
    .map((raw) => STAGE_ALIASES[raw] ?? (raw as PipelineStage));

  if (stages.length === 0) return null;

  // If multiple pipeline labels coexist, pick the most "active" one first.
  const precedence: PipelineStage[] = [
    "brainstorm",
    "design",
    "plan",
    "dev",
    "review",
    "fix",
    "blocked",
    "done",
    "todo",
  ];
  for (const stage of precedence) {
    if (stages.includes(stage)) return stage;
  }
  return stages[0] ?? null;
}

export function readPriorityRank(labels: string[]): number {
  if (labels.includes(`${PRIORITY_PREFIX}high`)) {
    return 3;
  }

  if (labels.includes(`${PRIORITY_PREFIX}medium`)) {
    return 2;
  }

  if (labels.includes(`${PRIORITY_PREFIX}low`)) {
    return 1;
  }

  return 0;
}
