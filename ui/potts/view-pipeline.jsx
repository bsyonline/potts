// Pipeline view — the main "live workflow" canvas
const PipelineView = ({ project, issues, agents, totalProgress, currentStepText, onOpenIssue, onOpenReview, onOpenBrainstorm, onOpenPlan }) => {
  const stages = window.OrchestraData.PIPELINE_STAGES;

  // Group issues by status, mapping in-review→review
  const grouped = {};
  stages.forEach(s => grouped[s.id] = []);
  issues.forEach((i) => {
    const s = i.status === "in-review" ? "review" : i.status;
    if (grouped[s]) grouped[s].push(i);
  });

  const stats = {
    inFlight: issues.filter(i => !["queued", "merged", "brainstorm", "plan"].includes(i.status === "in-review" ? "review" : i.status)).length,
    queued: grouped.queued.length,
    merged: grouped.merged.length,
    busyAgents: agents.filter(a => a.busy).length,
  };

  return (
    <div className="view view-pipeline">
      <Topbar
        title="Pipeline"
        subtitle={`Watch ${project.name} ship — ${stats.inFlight} in flight, ${stats.queued} queued`}
        actions={
          <>
            <Pill tone="neutral"><Icon name="branch" size={12}/> {project.defaultBranch}</Pill>
            <Pill tone="success"><Icon name="check" size={12}/> CI passing</Pill>
          </>
        }
      />

      <div className="pipeline-stats">
        <Stat label="In flight"      value={stats.inFlight} hint="Active across all stages" />
        <Stat label="Queued"         value={stats.queued}   hint="Awaiting a dev agent" />
        <Stat label="Shipped today"  value={stats.merged}   hint="Merged to main" tone="success" />
        <Stat label="Working agents" value={`${stats.busyAgents}/${agents.length - 1}`} hint="Excludes scheduler" tone="accent" />
      </div>

      <div className="pipeline-board">
        {stages.map((stage) => (
          <div key={stage.id} className="pipeline-col">
            <div className="pipeline-col-head">
              <div className="pipeline-col-title">
                <span className={`stage-dot stage-${stage.id}`} />
                <span>{stage.label}</span>
                <span className="pipeline-col-count">{grouped[stage.id].length}</span>
              </div>
              <div className="pipeline-col-hint">{stage.hint}</div>
            </div>
            <div className="pipeline-col-body">
              {grouped[stage.id].length === 0 && (
                <div className="pipeline-empty">—</div>
              )}
              {grouped[stage.id].map((issue) => {
                const dev = agents.find(a => a.id === issue.assignee);
                const rev = agents.find(a => a.id === issue.reviewer);
                const step = currentStepText(issue.number);
                const prog = totalProgress(issue.number);
                const onClick = () => {
                  if (issue.status === "brainstorm") return onOpenBrainstorm?.(issue);
                  if (issue.status === "plan") return onOpenPlan?.(issue);
                  if (issue.status === "in-review" || issue.status === "review") return onOpenReview(issue);
                  return onOpenIssue(issue);
                };
                return (
                  <div key={issue.number} className="issue-card" onClick={onClick}>
                    <div className="issue-card-head">
                      <span className="issue-num">#{issue.number}</span>
                      <div className="issue-labels">
                        {issue.labels?.slice(0, 2).map(l => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
                      </div>
                    </div>
                    <div className="issue-card-title">{issue.title}</div>
                    {step && (
                      <div className="issue-step">
                        <span className={`step-dot step-${step.actor}`} />
                        <span className="step-text">{step.text}</span>
                      </div>
                    )}
                    {prog != null && (
                      <div className="issue-progress">
                        <div className="issue-progress-fill" style={{ width: `${Math.round(prog * 100)}%` }} />
                      </div>
                    )}
                    <div className="issue-card-foot">
                      <div className="issue-actors">
                        {dev && <Avatar agent={dev} size={20} ring />}
                        {rev && <Avatar agent={rev} size={20} ring />}
                      </div>
                      {issue.pr && <span className="issue-pr">PR #{issue.pr}</span>}
                      {issue.mergedAt && <span className="issue-pr">{issue.mergedAt}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const Stat = ({ label, value, hint, tone = "neutral" }) => (
  <div className={`stat stat-${tone}`}>
    <div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div>
    {hint && <div className="stat-hint">{hint}</div>}
  </div>
);

window.PipelineView = PipelineView;
