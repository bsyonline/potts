import type { PipelineStage } from "../types.js";

export type SkillSelectionReason =
  | "stage_default"
  | "stage_required_fallback"
  | "no_skill";

export interface SkillSelectionInput {
  stage: PipelineStage;
  agentSkills: string[];
  stageDefaultSkill?: string | string[] | null;
  requiredStageSkill?: string | string[] | null;
  manualOverrideSkill?: string | null;
  isReadable: (path: string) => boolean;
}

export interface SkillSelectionResult {
  selectedSkill: string | null;
  selectedSkills: string[];
  reason: SkillSelectionReason;
  fallback: boolean;
}

export function selectSkillForRun(input: SkillSelectionInput): SkillSelectionResult {
  const normalizeCandidates = (value?: string | string[] | null): string[] =>
    Array.isArray(value) ? value : value ? [value] : [];
  const readableCandidates = (value?: string | string[] | null): string[] => {
    const candidates = normalizeCandidates(value);
    const readable = candidates.filter((path) => input.isReadable(path));
    return readable.length === candidates.length ? readable : [];
  };

  const stageDefaultSkills = readableCandidates(input.stageDefaultSkill);
  if (stageDefaultSkills.length > 0) {
    const requiredExtras = readableCandidates(input.requiredStageSkill)
      .filter((path) => !stageDefaultSkills.includes(path));
    const selectedSkills = [...stageDefaultSkills, ...requiredExtras];
    return { selectedSkill: selectedSkills[0]!, selectedSkills, reason: "stage_default", fallback: false };
  }

  const requiredStageSkills = readableCandidates(input.requiredStageSkill);
  if (requiredStageSkills.length > 0) {
    return {
      selectedSkill: requiredStageSkills[0]!,
      selectedSkills: requiredStageSkills,
      reason: "stage_required_fallback",
      fallback: true,
    };
  }

  return {
    selectedSkill: null,
    selectedSkills: [],
    reason: "no_skill",
    fallback: Boolean(input.stageDefaultSkill || input.requiredStageSkill || input.manualOverrideSkill),
  };
}
