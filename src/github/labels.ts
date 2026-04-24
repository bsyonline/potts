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
  const stageLabel = labels.find(isPipelineLabel);
  if (!stageLabel) {
    return null;
  }

  return stageLabel.slice(PIPELINE_PREFIX.length) as PipelineStage;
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
