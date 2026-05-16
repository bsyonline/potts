// Activity timeline + Agents + Settings + Project overview views

// ─── Activity Timeline ──────────────────────────────────────────
const ActivityView = ({ activity, agents }) => {
  const iconFor = (kind) => ({
    open: "issue", assign: "sparkle", branch: "branch", commit: "dot",
    pr: "pr", ci: "check", review: "comment", merge: "merge",
  }[kind] || "dot");
  const toneFor = (kind) => ({
    open: "info", assign: "accent", branch: "neutral", commit: "neutral",
    pr: "purple", ci: "success", review: "warn", merge: "success",
  }[kind] || "neutral");

  const actorOf = (id) => agents.find(a => a.id === id) || { avatar: id?.[0]?.toUpperCase() || "?", short: id, color: "oklch(70% 0.04 250)" };

  return (
    <div className="view view-activity">
      <Topbar
        title="Activity"
        subtitle={`${activity.length} events · live feed`}
        actions={<Pill tone="success"><span className="pulse on"/> Live</Pill>}
      />

      <div className="activity-feed">
        {activity.map((e, i) => {
          const actor = actorOf(e.actor);
          return (
            <div key={i} className="activity-row">
              <div className="activity-time">{e.t}</div>
              <div className={`activity-glyph activity-${e.kind}`}>
                <Icon name={iconFor(e.kind)} size={12}/>
              </div>
              <div className="activity-body">
                <div className="activity-text">
                  <Avatar agent={actor} size={18}/>
                  <strong>{actor.short || actor.name || actor.avatar}</strong>
                  <span>{e.text}</span>
                </div>
                {e.issue && <Pill tone={toneFor(e.kind)}>#{e.issue}</Pill>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ─── Agents Roster ──────────────────────────────────────────────
const AgentsView = ({ agents, issues, agentSkills }) => {
  const skills = window.OrchestraData.SEED_SKILLS;
  const tools = window.OrchestraData.SEED_TOOLS;
  const [extraAgents, setExtraAgents] = React.useState([]);
  const [modalOpen, setModalOpen] = React.useState(false);
  const allAgents = [...agents, ...extraAgents];
  const handleAdd = (agent) => {
    setExtraAgents((prev) => [...prev, agent]);
    setModalOpen(false);
  };
  return (
    <div className="view view-agents">
      <Topbar
        title="Agents"
        subtitle={`${allAgents.length} configured · ${allAgents.filter(a=>a.busy).length} working now`}
        actions={<button className="btn" onClick={() => setModalOpen(true)}><Icon name="plus" size={13}/> Add agent</button>}
      />
      <div className="agents-grid">
        {allAgents.map((a) => {
          const current = issues.find(i => i.number === a.currentIssue);
          return (
            <div key={a.id} className="agent-card">
              <div className="agent-card-head">
                <Avatar agent={a} size={42}/>
                <div className="agent-card-titles">
                  <div className="agent-card-name">{a.short || a.name}</div>
                  <div className="agent-card-role">{a.role}</div>
                </div>
                <div className={`agent-status ${a.busy ? "busy" : "idle"}`}>
                  <span className="agent-status-dot"/>
                  {a.busy ? "Working" : "Idle"}
                </div>
              </div>
              <p className="agent-persona">{a.persona}</p>
              <div className="agent-card-meta">
                <div><span className="muted-text">Model</span><code>{a.model}</code></div>
                {current && <div><span className="muted-text">Current</span><span>#{current.number} {current.title.slice(0, 28)}{current.title.length > 28 ? "…" : ""}</span></div>}
                {agentSkills && (
                  <div><span className="muted-text">Skills</span>
                    <div className="agent-skill-chips">
                      {(agentSkills[a.id] || []).map(sid => {
                        const sk = skills.find(s => s.id === sid);
                        if (!sk) return null;
                        const tool = tools.find(t => t.id === sk.tool);
                        return <span key={sid} className="agent-skill-chip"><span className="tool-glyph tool-glyph-sm" style={{background: tool?.color}}>{tool?.glyph}</span>{sk.name}</span>;
                      })}
                      {(!agentSkills[a.id] || agentSkills[a.id].length === 0) && <span className="muted-text">none</span>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {modalOpen && <AddAgentModal onClose={() => setModalOpen(false)} onAdd={handleAdd} />}
    </div>
  );
};

const AGENT_PALETTE = [
  "oklch(62% 0.16 265)", "oklch(64% 0.15 295)", "oklch(64% 0.14 25)",
  "oklch(66% 0.13 145)", "oklch(72% 0.13 230)", "oklch(68% 0.15 65)",
  "oklch(60% 0.16 320)", "oklch(58% 0.18 268)",
];

const AddAgentModal = ({ onClose, onAdd }) => {
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("Developer");
  const [model, setModel] = React.useState("claude-sonnet-4.5");
  const [persona, setPersona] = React.useState("");
  const [color, setColor] = React.useState(AGENT_PALETTE[0]);

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = `${role.toLowerCase().slice(0,3)}-${Date.now().toString(36).slice(-4)}`;
    onAdd({
      id, name, short: name,
      role, model,
      avatar: name.trim()[0].toUpperCase(),
      color,
      persona: persona || `New ${role.toLowerCase()} agent.`,
      busy: false, workedOn: 0,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <header className="modal-head">
          <h3>Add agent</h3>
          <button type="button" className="modal-close" onClick={onClose}><Icon name="x" size={14}/></button>
        </header>
        <div className="modal-body">
          <div className="modal-row"><label>Name</label><input autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Bashir" /></div>
          <div className="modal-row"><label>Role</label>
            <select className="modal-select" value={role} onChange={e=>setRole(e.target.value)}>
              {["PM","Architect","Developer","Reviewer","Scheduler"].map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="modal-row"><label>Model</label>
            <select value={model} onChange={e=>setModel(e.target.value)}>
              <option>claude-sonnet-4.5</option>
              <option>claude-haiku-4.5</option>
              <option>claude-opus-4.5</option>
            </select>
          </div>
          <div className="modal-row"><label>Persona</label><textarea value={persona} onChange={e=>setPersona(e.target.value)} placeholder="A short note about how this agent works" rows={2}/></div>
          <div className="modal-row"><label>Color</label>
            <div className="swatches">
              {AGENT_PALETTE.map(c => (
                <button key={c} type="button" className={`swatch ${color===c?"on":""}`} style={{background:c}} onClick={()=>setColor(c)} aria-label="color"/>
              ))}
            </div>
          </div>
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}><Icon name="plus" size={12}/> Add agent</button>
        </footer>
      </form>
    </div>
  );
};

// ─── Settings ───────────────────────────────────────────────────
const SettingsView = ({ project }) => {
  const cfg = project?.config || window.OrchestraData.SEED_CONFIG;
  return (
    <div className="view view-settings">
      <Topbar
        title="Settings"
        subtitle="Connections, policies, and triggers"
      />
      <div className="settings-stack">
        <SettingsBlock title="GitHub connection" hint="Where Orchestra reads issues and writes PRs">
          <Field label="Repository" value={cfg.github.repo} mono />
          <Field label="Access token" value={cfg.github.token} mono />
          <Field label="Webhook URL" value={cfg.github.webhook} mono />
        </SettingsBlock>

        <SettingsBlock title="Workflow policy" hint="How agents are scheduled and PRs are merged">
          <Toggle label="Auto-merge on approval" checked={cfg.policy.autoMergeOnApprove} />
          <Toggle label="Require green CI" checked={cfg.policy.requireGreenCI} />
          <Toggle label="Require two approvals" checked={cfg.policy.requireTwoApprovals} />
          <Field label="Max concurrent dev agents" value={cfg.policy.maxConcurrentDevAgents} />
          <Field label="Max concurrent review agents" value={cfg.policy.maxConcurrentReviewAgents} />
          <Field label="Branch prefix" value={cfg.policy.branchPrefix} mono />
        </SettingsBlock>

        <SettingsBlock title="Triggers" hint="What makes the scheduler pick up an issue">
          <Field label="On issue label" value={cfg.triggers.onIssueLabel.join(", ")} mono />
          <Field label="Skip labels" value={cfg.triggers.skipLabels.join(", ")} mono />
          <Field label="Working hours" value={cfg.triggers.workingHours} />
        </SettingsBlock>

        <SettingsBlock title="Notifications" hint="Where to send activity">
          <Field label="Slack channel" value={cfg.notifications.slack} mono />
          <Field label="Email digests" value={cfg.notifications.email} />
        </SettingsBlock>
      </div>
    </div>
  );
};

const SettingsBlock = ({ title, hint, children }) => (
  <section className="settings-block">
    <div className="settings-head">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
    </div>
    <div className="settings-body">{children}</div>
  </section>
);

const Field = ({ label, value, mono }) => (
  <div className="field-row">
    <div className="field-label">{label}</div>
    <div className={`field-value ${mono ? "mono" : ""}`}>{value}</div>
  </div>
);

const Toggle = ({ label, checked }) => (
  <div className="field-row">
    <div className="field-label">{label}</div>
    <div className={`toggle ${checked ? "on" : ""}`}><span className="toggle-knob"/></div>
  </div>
);

window.ActivityView = ActivityView;
window.AgentsView = AgentsView;
window.SettingsView = SettingsView;
