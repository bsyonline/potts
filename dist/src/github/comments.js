export function buildStageSummary(role, stage, signal) {
    return [
        `Status update: ${stage}`,
        "",
        `Role: ${role}`,
        `Signal: ${signal.type}`,
        `Summary: ${signal.summary}`,
        signal.outcome ? `Outcome: ${signal.outcome}` : null,
        signal.detailsUrl ? `Details: ${signal.detailsUrl}` : null
    ]
        .filter(Boolean)
        .join("\n");
}
export async function addIssueComment(client, config, issue, body) {
    await client.issues.createComment({
        owner: config.githubOwner,
        repo: config.githubRepo,
        issue_number: issue.number,
        body
    });
}
export async function listIssueComments(client, config, issue) {
    const response = await client.issues.listComments({
        owner: config.githubOwner,
        repo: config.githubRepo,
        issue_number: issue.number,
        per_page: 100
    });
    return response.data.map((comment) => comment.body ?? "").filter(Boolean);
}
export function findLatestReviewSummary(comments) {
    for (const body of [...comments].reverse()) {
        if (!body.includes("Status update: in_review")) {
            continue;
        }
        if (!body.includes("Signal: REVIEW_COMPLETE")) {
            continue;
        }
        return body;
    }
    return null;
}
export function buildRetrySummary(role, stage, attempt, maxRetries, errorSummary) {
    return [
        `Status update: ${stage}`,
        "",
        `Role: ${role}`,
        "Signal: RETRYING",
        `Summary: Attempt ${attempt} of ${maxRetries} failed. ${errorSummary}`,
        "Coordinator will retry this stage automatically."
    ].join("\n");
}
export function buildBlockedFailureSummary(role, stage, attempt, maxRetries, errorSummary) {
    return [
        `Status update: ${stage}`,
        "",
        `Role: ${role}`,
        "Signal: FAILED",
        `Summary: Stage failed after ${attempt} of ${maxRetries} allowed attempts. ${errorSummary}`,
        `Blocked from stage: ${stage}`,
        `Resume by moving the issue back to pipeline:${stage} after fixing the underlying problem.`
    ].join("\n");
}
