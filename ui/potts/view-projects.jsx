// Projects overview view + project switcher

const ProjectsView = ({ projects, activeProjectId, onSelectProject }) => {
  return (
    <div className="view view-projects">
      <Topbar
        title="Projects"
        subtitle={`${projects.length} repos under Orchestra control`}
        actions={<button className="btn"><Icon name="plus" size={13}/> Connect repo</button>}
      />
      <div className="projects-grid">
        {projects.map((p) => {
          const active = p.id === activeProjectId;
          const inFlight = p.issues.filter(i => !["queued", "merged"].includes(i.status === "in-review" ? "review" : i.status)).length;
          const queued = p.issues.filter(i => i.status === "queued").length;
          const merged = p.issues.filter(i => i.status === "merged").length;
          return (
            <div key={p.id} className={`project-card ${active ? "active" : ""}`} onClick={() => onSelectProject(p.id)}>
              <div className="project-card-head">
                <div className="project-card-emblem" style={{ background: p.color }}>{p.glyph}</div>
                <div className="project-card-titles">
                  <div className="project-card-name">{p.name}</div>
                  <div className="project-card-org">{p.repo}</div>
                </div>
                <Pill tone={p.ciStatus === "passing" ? "success" : "danger"}>
                  <Icon name={p.ciStatus === "passing" ? "check" : "x"} size={11}/> CI {p.ciStatus}
                </Pill>
              </div>
              <p className="project-card-desc">{p.description}</p>
              <div className="project-card-tags">
                <Pill tone="neutral">{p.language}</Pill>
                <Pill tone="neutral"><Icon name="branch" size={11}/> {p.defaultBranch}</Pill>
                <Pill tone="neutral"><Icon name="star" size={11}/> {p.stars.toLocaleString()}</Pill>
                <Pill tone="accent"><Icon name="agents" size={11}/> {p.enabledAgents.length} agents</Pill>
              </div>
              <div className="project-card-stats">
                <div><span className="stat-num">{inFlight}</span><span className="stat-key">In flight</span></div>
                <div><span className="stat-num">{queued}</span><span className="stat-key">Queued</span></div>
                <div><span className="stat-num">{merged}</span><span className="stat-key">Merged</span></div>
                <div><span className="stat-num">{p.metrics.avgCycleHours}h</span><span className="stat-key">Avg cycle</span></div>
              </div>
              <div className="project-card-foot">
                {active ? <Pill tone="accent"><Icon name="dot" size={10}/> Active</Pill> : <span className="muted-text">Click to open →</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ProjectSwitcher = ({ projects, activeProjectId, onChange, compact }) => {
  const [open, setOpen] = React.useState(false);
  const active = projects.find(p => p.id === activeProjectId) || projects[0];
  return (
    <div className="project-switcher">
      <button className="project-switcher-btn" onClick={() => setOpen(o => !o)}>
        <div className="project-emblem" style={{ background: active.color }}>{active.glyph}</div>
        {!compact && (
          <>
            <div className="project-meta">
              <div className="project-name">{active.name}</div>
              <div className="project-org">{active.org}</div>
            </div>
            <Icon name="chevronDown" size={12} className="project-switcher-chev"/>
          </>
        )}
      </button>
      {open && (
        <>
          <div className="popover-backdrop" onClick={() => setOpen(false)}/>
          <div className="project-switcher-menu">
            <div className="project-switcher-menu-label">Switch project</div>
            {projects.map((p) => (
              <button
                key={p.id}
                className={`project-switcher-item ${p.id === activeProjectId ? "active" : ""}`}
                onClick={() => { onChange(p.id); setOpen(false); }}
              >
                <div className="project-emblem" style={{ background: p.color, width: 22, height: 22 }}>{p.glyph}</div>
                <div className="project-switcher-item-titles">
                  <div className="project-switcher-item-name">{p.name}</div>
                  <div className="project-switcher-item-org">{p.repo}</div>
                </div>
                {p.id === activeProjectId && <Icon name="check" size={13}/>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

window.ProjectsView = ProjectsView;
window.ProjectSwitcher = ProjectSwitcher;
