// Skills view — Potts is the source of truth.
// Right pane shows the skill's full SKILL.md body, inline-editable.
// For builtin skills, the first edit auto-forks to a custom override.

const { useState: useSk, useRef: useSkRef, useEffect: useSkEffect } = React;

const SkillsView = ({ agents, agentSkills, onToggleAgentSkill, skills, setSkills }) => {
  const tools = window.OrchestraData.SEED_TOOLS;
  const [filter, setFilter] = useSk("all");
  const [query, setQuery]   = useSk("");
  const [selectedId, setSelectedId] = useSk(skills[0]?.id);

  const filtered = skills.filter(s => {
    if (filter !== "all" && s.source !== filter) return false;
    if (query && !`${s.name} ${s.category} ${s.description}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const skill = skills.find(s => s.id === selectedId) || filtered[0];
  const overriddenBy = (sk) => skills.find(o => o.replaces === sk.id && o.source === "custom");
  const overrides    = (sk) => sk.replaces ? skills.find(o => o.id === sk.replaces) : null;

  const counts = {
    all: skills.length,
    builtin: skills.filter(s => s.source === "builtin").length,
    custom: skills.filter(s => s.source === "custom").length,
  };

  const toggleInstall = (skillId, toolId) => {
    setSkills(prev => prev.map(s => {
      if (s.id !== skillId) return s;
      const has = (s.installedIn || []).includes(toolId);
      return { ...s, installedIn: has ? s.installedIn.filter(t => t !== toolId) : [...(s.installedIn || []), toolId] };
    }));
  };

  // Patch a skill. If it's builtin, fork to custom first.
  const patchSkill = (sk, patch) => {
    if (sk.source === "builtin") {
      const id = `skill-custom-${Date.now().toString(36).slice(-5)}`;
      const draft = { ...sk, ...patch, id, source: "custom", version: "0.1.0", author: "you", replaces: sk.id };
      setSkills(prev => [...prev, draft]);
      setSelectedId(id);
      return id;
    }
    setSkills(prev => prev.map(s => s.id === sk.id ? { ...s, ...patch } : s));
    return sk.id;
  };

  const deleteCustom = (sk) => {
    setSkills(prev => prev.filter(s => s.id !== sk.id));
    setSelectedId(skills.find(s => s.id !== sk.id)?.id);
  };

  const newSkill = () => {
    const id = `skill-custom-${Date.now().toString(36).slice(-5)}`;
    const draft = {
      id, name: "Untitled skill", category: "Read", source: "custom",
      version: "0.1.0", author: "you", ops: [],
      description: "Describe what this skill does.",
      body: "# Untitled skill\n\nDescribe what this skill does, when to use it, and what it should *not* do.\n\n## Steps\n1. \n2. \n",
      risk: "low", installedIn: []
    };
    setSkills(prev => [...prev, draft]);
    setSelectedId(id);
  };

  return (
    <div className="view view-skills">
      <Topbar
        title="Skills"
        subtitle={`Potts skills library · ${counts.builtin} built-in · ${counts.custom} custom`}
        actions={
          <>
            <div className="seg-control">
              {[
                { id: "all",     label: "All",      n: counts.all },
                { id: "builtin", label: "Built-in", n: counts.builtin },
                { id: "custom",  label: "Custom",   n: counts.custom },
              ].map(opt => (
                <button key={opt.id} className={`seg-btn ${filter === opt.id ? "active" : ""}`} onClick={() => setFilter(opt.id)}>
                  {opt.label} <span className="seg-count">{opt.n}</span>
                </button>
              ))}
            </div>
            <div className="search-input">
              <Icon name="search" size={13}/>
              <input placeholder="Search skills" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <button className="btn btn-primary" onClick={newSkill}>
              <Icon name="plus" size={13}/> New skill
            </button>
          </>
        }
      />

      <div className="skills-layout">
        <div className="skills-list">
          {filtered.map(s => {
            const overrider = overriddenBy(s);
            return (
              <div
                key={s.id}
                className={`skill-row ${selectedId === s.id ? "active" : ""} ${overrider ? "skill-row-overridden" : ""}`}
                onClick={() => setSelectedId(s.id)}
              >
                <span className={`skill-source-chip ${s.source}`}>{s.source === "custom" ? "✱" : "P"}</span>
                <div className="skill-row-main">
                  <div className="skill-row-title">
                    {s.name}
                    {overrider && <Pill tone="warn" style={{ marginLeft: 6 }}>overridden</Pill>}
                  </div>
                  <div className="skill-row-meta">
                    <Pill tone="neutral">{s.category}</Pill>
                    <Pill tone={s.risk === "high" ? "danger" : s.risk === "med" ? "warn" : "neutral"}>risk: {s.risk}</Pill>
                    <span className="muted-text mono">v{s.version}</span>
                  </div>
                </div>
                <div className="skill-row-equipped">
                  {(s.installedIn || []).slice(0, 4).map(tid => {
                    const t = tools.find(x => x.id === tid);
                    return <span key={tid} className="tool-glyph tool-glyph-sm" style={{ background: t?.color }} title={t?.name}>{t?.glyph}</span>;
                  })}
                  {(s.installedIn || []).length === 0 && <span className="muted-text">—</span>}
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && <div className="muted-text" style={{ padding: 24, textAlign: "center" }}>No skills match.</div>}
        </div>

        <div className="skills-detail">
          {skill ? (
            <SkillEditorPane
              key={skill.id}
              skill={skill}
              tools={tools}
              agents={agents}
              agentSkills={agentSkills}
              onToggleAgentSkill={onToggleAgentSkill}
              onToggleInstall={toggleInstall}
              onPatch={(patch) => patchSkill(skill, patch)}
              onDelete={() => deleteCustom(skill)}
              overrides={overrides(skill)}
              overridden={overriddenBy(skill)}
            />
          ) : <Empty title="No skill selected" />}
        </div>
      </div>
    </div>
  );
};

// ─── Editable skill pane (single mode — always editable) ──────────
const SkillEditorPane = ({ skill, tools, agents, agentSkills, onToggleAgentSkill, onToggleInstall, onPatch, onDelete, overrides, overridden }) => {
  const isBuiltin = skill.source === "builtin";
  const [forkBanner, setForkBanner] = useSk(false);

  const handleEdit = (patch) => {
    if (isBuiltin && !forkBanner) setForkBanner(true);
    onPatch(patch);
  };

  return (
    <div className="skill-detail-inner">
      <div className="skill-detail-head">
        <span className={`skill-source-chip skill-source-chip-lg ${skill.source}`}>{skill.source === "custom" ? "✱" : "P"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="muted-text">
            {isBuiltin ? "Built-in · Potts" : `Custom · by ${skill.author}`} · <span className="mono">v{skill.version}</span>
          </div>
          <input
            className="skill-edit-title"
            value={skill.name}
            onChange={e => handleEdit({ name: e.target.value })}
            placeholder="Skill name"
          />
          <div className="skill-meta-row">
            <label className="skill-meta-field">
              <span>Category</span>
              <select value={skill.category} onChange={e => handleEdit({ category: e.target.value })}>
                {["Read", "Write", "Review", "Plan", "Ops"].map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="skill-meta-field">
              <span>Risk</span>
              <select value={skill.risk} onChange={e => handleEdit({ risk: e.target.value })}>
                {["low", "med", "high"].map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="skill-detail-actions">
          <span className="saved-flash">Saved</span>
          <button className="btn btn-confirm" onClick={() => {
            const el = document.querySelector('.skill-detail-actions .saved-flash');
            if (el) el.classList.remove('show'); void el?.offsetWidth; el?.classList.add('show');
          }} title="Saved"><Icon name="check" size={12}/></button>
          {!isBuiltin && (
            <button className="btn btn-danger" onClick={onDelete} title="Delete custom skill"><Icon name="x" size={12}/></button>
          )}
        </div>
      </div>

      {isBuiltin && (
        <div className="skill-banner skill-banner-info">
          <Icon name="dot" size={11}/> Built-in skill — your edits will fork it into a custom version that overrides the original.
        </div>
      )}
      {overrides && (
        <div className="skill-banner skill-banner-info">
          <Icon name="dot" size={11}/> Replaces built-in <strong>{overrides.name}</strong> wherever installed.
        </div>
      )}
      {overridden && (
        <div className="skill-banner skill-banner-warn">
          <Icon name="dot" size={11}/> Overridden by your custom <strong>{overridden.name}</strong>.
        </div>
      )}

      <SkillBodyEditor body={skill.body || ""} onChange={(body) => handleEdit({ body })} />

      <div className="skill-side-grid">
        <div>
          <div className="section-label">Install in tools</div>
          <div className="skill-install-grid">
            {tools.map(t => {
              const installed = (skill.installedIn || []).includes(t.id);
              return (
                <div key={t.id} className={`skill-install-card ${installed ? "on" : ""}`}>
                  <span className="tool-glyph" style={{ background: t.color }}>{t.glyph}</span>
                  <div className="skill-install-titles">
                    <div>{t.name}</div>
                    <div className="muted-text">{t.vendor}</div>
                  </div>
                  <button className={`btn ${installed ? "btn-primary" : ""}`} onClick={() => onToggleInstall(skill.id, t.id)}>
                    {installed ? <><Icon name="check" size={12}/> Installed</> : "Install"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="section-label">Equipped by agents</div>
          <div className="skill-equip-list">
            {agents.filter(a => a.role !== "Scheduler" || skill.category === "Ops").map(a => {
              const equipped = (agentSkills[a.id] || []).includes(skill.id);
              return (
                <div key={a.id} className="skill-equip-row">
                  <Avatar agent={a} size={24} />
                  <div className="skill-equip-name">
                    <div>{a.short || a.name}</div>
                    <div className="muted-text">{a.role}</div>
                  </div>
                  <button className={`btn ${equipped ? "btn-primary" : ""}`} onClick={() => onToggleAgentSkill(a.id, skill.id)}>
                    {equipped ? <><Icon name="check" size={12}/> Equipped</> : "Equip"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

// Markdown body — auto-growing textarea with simple syntax highlight underlay
const SkillBodyEditor = ({ body, onChange }) => {
  const ref = useSkRef(null);
  useSkEffect(() => {
    if (!ref.current) return;
    ref.current.style.height = "auto";
    ref.current.style.height = ref.current.scrollHeight + "px";
  }, [body]);
  return (
    <div className="skill-body-wrap">
      <div className="skill-body-toolbar">
        <span className="skill-body-filename mono">SKILL.md</span>
        <span className="muted-text">Markdown · auto-saves as you type</span>
      </div>
      <textarea
        ref={ref}
        className="skill-body-editor mono"
        value={body}
        onChange={e => onChange(e.target.value)}
        spellCheck={false}
        placeholder="# Skill name&#10;&#10;What it does, when to use it..."
      />
    </div>
  );
};

window.SkillsView = SkillsView;
