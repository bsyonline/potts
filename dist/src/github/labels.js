export const PIPELINE_PREFIX = "pipeline:";
export const PRIORITY_PREFIX = "priority:";
export function pipelineLabel(stage) {
    return `${PIPELINE_PREFIX}${stage}`;
}
export function isPipelineLabel(label) {
    return label.startsWith(PIPELINE_PREFIX);
}
export function readPipelineStage(labels) {
    const stageLabel = labels.find(isPipelineLabel);
    if (!stageLabel) {
        return null;
    }
    return stageLabel.slice(PIPELINE_PREFIX.length);
}
export function readPriorityRank(labels) {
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
