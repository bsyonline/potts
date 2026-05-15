// PR Review view — diff with inline comments and review summary
const ReviewView = ({ project, issue, issues, agents, onOpenIssue }) => {
  const targetIssue = issue || issues.find(i => i.status === "in-review" || i.status === "review") || issues.find(i => i.pr);
  const SEED_DIFF = project.diff;
  const SEED_INLINE_COMMENTS = project.inlineComments || [];
  const SEED_REVIEW_SUMMARY = project.reviewSummary;
  const SEED_PROJECT = project;
  const [activeFile, setActiveFile] = React.useState(SEED_DIFF.files[0].path);

  if (!targetIssue) return <div className="view"><Empty title="No PR open" body="Run the workflow to open one." /></div>;

  const dev = agents.find(a => a.id === targetIssue.assignee);
  const rev = agents.find(a => a.id === targetIssue.reviewer) || agents.find(a => a.role === "Reviewer");

  const file = SEED_DIFF.files.find(f => f.path === activeFile) || SEED_DIFF.files[0];
  const fileComments = SEED_INLINE_COMMENTS.filter(c => c.file === file.path);

  return (
    <div className="view view-review">
      <Topbar
        title={<>PR #{targetIssue.pr} <span className="title-muted">· {targetIssue.title}</span></>}
        subtitle={<>
          <span className="muted-text">{SEED_PROJECT.repo}</span>
          <span className="dot-sep">·</span>
          <code className="branch-tag">{targetIssue.branch}</code>
          <span className="dot-sep">→</span>
          <code className="branch-tag">{SEED_PROJECT.defaultBranch}</code>
        </>}
        actions={
          <>
            <Pill tone="warn"><Icon name="comment" size={12}/> Changes requested</Pill>
            <Pill tone="success"><Icon name="check" size={12}/> CI green</Pill>
          </>
        }
      />

      <div className="review-layout">
        <div className="review-files">
          <div className="review-files-head">
            <span>Files changed</span>
            <span className="muted-text">{SEED_DIFF.files.length}</span>
          </div>
          {SEED_DIFF.files.map((f) => (
            <button
              key={f.path}
              className={`review-file ${activeFile === f.path ? "active" : ""}`}
              onClick={() => setActiveFile(f.path)}
            >
              <Icon name="file" size={13}/>
              <span className="review-file-path">{f.path}</span>
              <span className="review-file-stats">
                <span className="add">+{f.additions}</span>
                <span className="del">−{f.deletions}</span>
              </span>
            </button>
          ))}

          <div className="review-files-head" style={{ marginTop: 18 }}>
            <span>Participants</span>
          </div>
          {[dev, rev].filter(Boolean).map((a) => (
            <div key={a.id} className="review-participant">
              <Avatar agent={a} size={22}/>
              <div>
                <div className="participant-name">{a.short || a.name}</div>
                <div className="participant-role">{a.role}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="review-main">
          <div className="diff-head">
            <div className="diff-path">
              <Icon name="file" size={13}/>
              <code>{file.path}</code>
            </div>
            <div className="diff-stats">
              <span className="add">+{file.additions}</span>
              <span className="del">−{file.deletions}</span>
            </div>
          </div>

          <div className="diff">
            {file.hunks.map((hunk, hi) => (
              <div key={hi} className="hunk">
                <div className="hunk-header">{hunk.header}</div>
                {hunk.lines.map((line, li) => {
                  const lineComments = fileComments.filter(c => c.line === line.n && c.side === line.kind);
                  return (
                    <React.Fragment key={li}>
                      <div className={`diff-line diff-line-${line.kind}`}>
                        <span className="diff-gutter">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}</span>
                        <span className="diff-num">{line.n}</span>
                        <span className="diff-code">{line.text || "\u00A0"}</span>
                      </div>
                      {lineComments.map((c, ci) => (
                        <InlineComment key={ci} comment={c} agent={agents.find(a => a.id === c.author)} dev={dev} />
                      ))}
                    </React.Fragment>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="review-summary">
            <div className="review-summary-head">
              <Avatar agent={rev} size={26}/>
              <div>
                <div className="participant-name"><strong>{rev?.short || "Reviewer"}</strong> requested changes</div>
                <div className="muted-text">{SEED_REVIEW_SUMMARY.postedAt}</div>
              </div>
              <div className="review-summary-spacer" />
              <Pill tone="warn">Changes requested</Pill>
            </div>
            <div className="review-summary-body">
              {SEED_REVIEW_SUMMARY.body.split("\n").map((p, i) => <p key={i}>{p}</p>)}
            </div>
          </div>

          <div className="review-actions">
            <button className="btn"><Icon name="comment" size={13}/> Reply</button>
            <button className="btn"><Icon name="refresh" size={13}/> Re-run review</button>
            <div style={{ flex: 1 }}/>
            <button className="btn btn-primary" disabled>
              <Icon name="merge" size={13}/> Merge (waiting on fixes)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const InlineComment = ({ comment, agent, dev }) => (
  <div className={`inline-comment ${comment.status === "resolved" ? "resolved" : ""}`}>
    <div className="inline-comment-author">
      <Avatar agent={agent} size={20}/>
      <strong>{agent?.short || "Reviewer"}</strong>
      <span className="muted-text">commented</span>
      {comment.status === "resolved" && <Pill tone="success" style={{marginLeft: 6}}><Icon name="check" size={10}/> Resolved</Pill>}
    </div>
    <div className="inline-comment-body">{comment.body}</div>
    {comment.status === "open" && (
      <div className="inline-comment-reply">
        <Avatar agent={dev} size={18}/>
        <span className="muted-text">{dev?.short || "Dev"} is drafting a fix…</span>
        <span className="typing-dots"><span/><span/><span/></span>
      </div>
    )}
  </div>
);

window.ReviewView = ReviewView;
