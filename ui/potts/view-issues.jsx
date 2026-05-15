// Issues list + detail view
const IssuesView = ({ project, issues, agents, selectedIssue, setSelectedIssue, onOpenReview }) => {
  const [filter, setFilter] = React.useState("all");
  const [query, setQuery] = React.useState("");

  const filtered = issues.filter((i) => {
    const status = i.status === "in-review" ? "review" : i.status;
    if (filter === "open" && status === "merged") return false;
    if (filter === "merged" && status !== "merged") return false;
    if (filter === "active" && (status === "queued" || status === "merged")) return false;
    if (query && !`${i.number} ${i.title}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const selected = selectedIssue ? issues.find(i => i.number === selectedIssue) : filtered[0];

  return (
    <div className="view view-issues">
      <Topbar
        title="Issues"
        subtitle={`${filtered.length} of ${issues.length}`}
        actions={
          <div className="search-input">
            <Icon name="search" size={13}/>
            <input placeholder="Search issues" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        }
      />

      <div className="issues-layout">
        <div className="issues-list">
          <div className="filter-tabs">
            {["all", "open", "active", "merged"].map((f) => (
              <button key={f} className={`filter-tab ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          {filtered.map((i) => {
            const dev = agents.find(a => a.id === i.assignee);
            const isSel = selected && selected.number === i.number;
            return (
              <div key={i.number} className={`issue-row ${isSel ? "active" : ""}`} onClick={() => setSelectedIssue(i.number)}>
                <div className="issue-row-num">#{i.number}</div>
                <div className="issue-row-main">
                  <div className="issue-row-title">{i.title}</div>
                  <div className="issue-row-meta">
                    <StatusBadge status={i.status} />
                    {i.labels?.slice(0,2).map(l => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
                    <span className="muted-text">opened {i.createdAt} by {i.author}</span>
                  </div>
                </div>
                <div className="issue-row-actors">
                  {dev && <Avatar agent={dev} size={20} />}
                </div>
              </div>
            );
          })}
        </div>

        <div className="issues-detail">
          {selected ? <IssueDetail issue={selected} agents={agents} onOpenReview={onOpenReview} /> : <Empty title="No issue selected" body="Pick one from the list" />}
        </div>
      </div>
    </div>
  );
};

const IssueDetail = ({ issue, agents, onOpenReview }) => {
  const dev = agents.find(a => a.id === issue.assignee);
  const rev = agents.find(a => a.id === issue.reviewer);
  return (
    <div className="issue-detail">
      <div className="issue-detail-head">
        <div>
          <div className="issue-detail-num">{issue.author} · #{issue.number}</div>
          <h2>{issue.title}</h2>
          <div className="issue-detail-meta">
            <StatusBadge status={issue.status} />
            {issue.labels?.map(l => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
          </div>
        </div>
        {issue.pr && (
          <button className="btn btn-primary" onClick={() => onOpenReview(issue)}>
            <Icon name="pr" size={13}/> Open PR #{issue.pr}
          </button>
        )}
      </div>

      <div className="issue-detail-body">
        <div className="issue-section">
          <div className="section-label">Description</div>
          <p>{issue.body}</p>
        </div>

        <div className="issue-section">
          <div className="section-label">Assignment</div>
          <div className="assignment-row">
            <div className="assignment-cell">
              <div className="assignment-role">Dev agent</div>
              {dev ? <div className="assignment-agent"><Avatar agent={dev} size={28}/><div><div className="agent-name">{dev.short || dev.name}</div><div className="agent-meta">{dev.model}</div></div></div> : <div className="assignment-empty">— unassigned</div>}
            </div>
            <div className="assignment-cell">
              <div className="assignment-role">Review agent</div>
              {rev ? <div className="assignment-agent"><Avatar agent={rev} size={28}/><div><div className="agent-name">{rev.short || rev.name}</div><div className="agent-meta">{rev.model}</div></div></div> : <div className="assignment-empty">— pending</div>}
            </div>
            {issue.pr && (
              <div className="assignment-cell">
                <div className="assignment-role">Pull request</div>
                <div className="assignment-agent">
                  <div className="pr-glyph"><Icon name="pr" size={14}/></div>
                  <div>
                    <div className="agent-name">PR #{issue.pr}</div>
                    <div className="agent-meta">{issue.branch} · +{issue.additions || 0}/-{issue.deletions || 0}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="issue-section">
          <div className="section-label">Issue conversation</div>
          <div className="comment">
            <Avatar agent={{ avatar: issue.author?.[0]?.toUpperCase() || "?", color: "oklch(70% 0.04 250)" }} size={24}/>
            <div className="comment-body">
              <div className="comment-head"><strong>{issue.author}</strong> <span className="muted-text">opened this · {issue.createdAt}</span></div>
              <div className="comment-text">{issue.body}</div>
            </div>
          </div>
          {issue.assignee && dev && (
            <div className="comment">
              <Avatar agent={dev} size={24}/>
              <div className="comment-body">
                <div className="comment-head"><strong>{dev.short || dev.name}</strong> <span className="muted-text">picked this up</span></div>
                <div className="comment-text muted-text">Investigating. Will branch off <code>{window.OrchestraData.SEED_PROJECTS[0].defaultBranch}</code> and post a draft PR shortly.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

window.IssuesView = IssuesView;
