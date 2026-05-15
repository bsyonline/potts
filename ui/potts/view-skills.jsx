// Skills view — manage agent capabilities (skills bundles per tool)

const SkillsView = ({ agents, agentSkills, onToggleAgentSkill }) => {
  const skills = window.OrchestraData.SEED_SKILLS;
  const tools = window.OrchestraData.SEED_TOOLS;
  const [activeTool, setActiveTool] = React.useState("all");
  const [selectedSkill, setSelectedSkill] = React.useState(skills[0]?.id);

  const filtered = activeTool === "all" ? skills : skills.filter(s => s.tool === activeTool);
  const skill = skills.find(s => s.id === selectedSkill) || filtered[0];
  const toolOf = (id) => tools.find(t => t.id === id);

  const equippedBy = (skillId) => agents.filter(a => (agentSkills[a.id] || []).includes(skillId));

  return (
    <div className="view view-skills">
      <Topbar
        title="Skills"
        subtitle={`${skills.length} skills across ${tools.length} tools`}
        actions={<button className="btn"><Icon name="plus" size={13}/> New skill</button>}
      />

      <div className="skills-layout">
        <aside className="skills-side">
          <div className="section-label" style={{ padding: "0 12px 6px" }}>Tools</div>
          <button className={`tool-tab ${activeTool === "all" ? "active" : ""}`} onClick={() => setActiveTool("all")}>
            <span className="tool-glyph" style={{ background: "var(--text-2)" }}>★</span>
            <span>All skills</span>
            <span className="muted-text">{skills.length}</span>
          </button>
          {tools.map(t => {
            const count = skills.filter(s => s.tool === t.id).length;
            return (
              <button key={t.id} className={`tool-tab ${activeTool === t.id ? "active" : ""}`} onClick={() => setActiveTool(t.id)}>
                <span className="tool-glyph" style={{ background: t.color }}>{t.glyph}</span>
                <div className="tool-tab-titles">
                  <div>{t.name}</div>
                  <div className="muted-text">{t.vendor}</div>
                </div>
                <span className="muted-text">{count}</span>
              </button>
            );
          })}
        </aside>

        <div className="skills-list">
          {filtered.map(s => {
            const tool = toolOf(s.tool);
            const agentsWith = equippedBy(s.id);
            return (
              <div
                key={s.id}
                className={`skill-row ${selectedSkill === s.id ? "active" : ""}`}
                onClick={() => setSelectedSkill(s.id)}
              >
                <span className="tool-glyph" style={{ background: tool?.color }}>{tool?.glyph}</span>
                <div className="skill-row-main">
                  <div className="skill-row-title">{s.name}</div>
                  <div className="skill-row-meta">
                    <Pill tone="neutral">{s.category}</Pill>
                    <Pill tone={s.risk === "high" ? "danger" : s.risk === "med" ? "warn" : "neutral"}>risk: {s.risk}</Pill>
                    <span className="muted-text">{tool?.name}</span>
                  </div>
                </div>
                <div className="skill-row-equipped">
                  {agentsWith.slice(0, 3).map(a => <Avatar key={a.id} agent={a} size={18} ring />)}
                  {agentsWith.length === 0 && <span className="muted-text">unused</span>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="skills-detail">
          {skill ? (
            <>
              <div className="skill-detail-head">
                <span className="tool-glyph tool-glyph-lg" style={{ background: toolOf(skill.tool)?.color }}>{toolOf(skill.tool)?.glyph}</span>
                <div>
                  <div className="muted-text">{toolOf(skill.tool)?.name} · {skill.category}</div>
                  <h2>{skill.name}</h2>
                </div>
              </div>
              <p className="skill-desc">{skill.description}</p>

              <div className="section-label">Operations</div>
              <div className="skill-ops">
                {skill.ops.map(op => <code key={op} className="skill-op">{op}</code>)}
              </div>

              <div className="section-label">Equipped by</div>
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
                      <button
                        className={`btn ${equipped ? "btn-primary" : ""}`}
                        onClick={() => onToggleAgentSkill(a.id, skill.id)}
                      >
                        {equipped ? <><Icon name="check" size={12}/> Equipped</> : "Equip"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          ) : <Empty title="No skill selected" />}
        </div>
      </div>
    </div>
  );
};

window.SkillsView = SkillsView;
