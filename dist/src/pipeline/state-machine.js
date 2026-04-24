export function roleForStage(stage) {
    switch (stage) {
        case "in_dev":
            return "dev";
        case "in_review":
            return "review";
        case "fixing_review":
            return "fix";
        case "verifying":
            return "verify";
        case "blocked":
        default:
            return null;
    }
}
export function transition(stage, signal) {
    if (signal.type === "BLOCKED" || signal.type === "FAILED") {
        return {
            nextStage: "blocked",
            nextRole: null,
            summaryStatus: "blocked"
        };
    }
    switch (stage) {
        case "in_dev":
            return {
                nextStage: "in_review",
                nextRole: "review",
                summaryStatus: "progress"
            };
        case "in_review":
            if (signal.outcome === "needs_changes") {
                return {
                    nextStage: "fixing_review",
                    nextRole: "fix",
                    summaryStatus: "progress"
                };
            }
            return {
                nextStage: "done",
                nextRole: null,
                summaryStatus: "completed"
            };
        case "fixing_review":
            return {
                nextStage: "in_review",
                nextRole: "review",
                summaryStatus: "progress"
            };
        case "verifying":
            if (signal.outcome === "pass") {
                return {
                    nextStage: "done",
                    nextRole: null,
                    summaryStatus: "completed"
                };
            }
            return {
                nextStage: "fixing_review",
                nextRole: "fix",
                summaryStatus: "progress"
            };
        case "todo":
        case "blocked":
        case "done":
            throw new Error(`unsupported transition from ${stage}`);
    }
}
