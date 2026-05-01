import type { PipelineStage } from "../types.js";

export type SkillSelectionReason =
  | "manual_override"
  | "stage_default"
  | "first_available"
  | "no_skill";

export interface SkillSelectionInput {
  stage: PipelineStage;
  agentSkills: string[];
  stageDefaultSkill?: string | null;
  manualOverrideSkill?: string | null;
  isReadable: (path: string) => boolean;
}

export interface SkillSelectionResult {
  selectedSkill: string | null;
  reason: SkillSelectionReason;
  fallback: boolean;
}

export function selectSkillForRun(input: SkillSelectionInput): SkillSelectionResult {
  const hasSkill = (path?: string | null) => Boolean(path && input.agentSkills.includes(path) && input.isReadable(path));

  if (hasSkill(input.manualOverrideSkill)) {
    return { selectedSkill: input.manualOverrideSkill!, reason: "manual_override", fallback: false };
  }

  if (hasSkill(input.stageDefaultSkill)) {
    return { selectedSkill: input.stageDefaultSkill!, reason: "stage_default", fallback: false };
  }

  const first = input.agentSkills.find((path) => input.isReadable(path));
  if (first) {
    return {
      selectedSkill: first,
      reason: "first_available",
      fallback: Boolean(input.stageDefaultSkill || input.manualOverrideSkill),
    };
  }

  return {
    selectedSkill: null,
    reason: "no_skill",
    fallback: Boolean(input.stageDefaultSkill || input.manualOverrideSkill),
  };
}
