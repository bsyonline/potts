// Tools view — shows external coding tools detected in the local environment.
// Tools are where Potts skills get installed. This page is the inventory.

const ToolsView = ({ skills }) => {
  const tools = window.OrchestraData.SEED_TOOLS;
  const installed = tools.filter(t => t.installed);
  const available = tools.filter(t => !t.installed);

  const skillsFor = (toolId) => skills.filter(s => (s.installedIn || []).includes(toolId));

  return (
    <div className="view view-tools">
      <Topbar
        title="Tools"
        subtitle={`${installed.length} of ${tools.length} detected in this environment`}
        actions={<button className="btn"><Icon name="refresh" size={13}/> Re-scan</button>}
      />

      <div className="tools-body">
        <div className="section-label">Installed</div>
        <div className="tools-grid">
          {installed.map(t => {
            const ts = skillsFor(t.id);
            return (
              <div key={t.id} className="tool-card">
                <div className="tool-card-head">
                  <span className="tool-glyph tool-glyph-md" style={{ background: t.color }}>{t.glyph}</span>
                  <div className="tool-card-titles">
                    <div className="tool-card-name">{t.name}</div>
                    <div className="muted-text">{t.vendor}</div>
                  </div>
                  <Pill tone="ok"><Icon name="check" size={10}/> installed</Pill>
                </div>
                <p className="tool-card-desc">{t.description}</p>
                <div className="tool-card-fields">
                  <div className="tool-field"><span>Version</span><code className="mono">{t.version}</code></div>
                  {t.model && <div className="tool-field"><span>Model</span><code className="mono">{t.model}</code></div>}
                  <div className="tool-field"><span>Binary</span><code className="mono tool-bin">{t.binary}</code></div>
                  {t.lastUsed && <div className="tool-field"><span>Last used</span><span className="muted-text">{t.lastUsed}</span></div>}
                </div>
                <div className="tool-card-skills">
                  <div className="muted-text" style={{ fontSize: 11.5, marginBottom: 4 }}>Potts skills installed here · {ts.length}</div>
                  <div className="tool-card-skill-chips">
                    {ts.length === 0 && <span className="muted-text">— none</span>}
                    {ts.slice(0, 5).map(s => (
                      <span key={s.id} className={`tool-skill-chip ${s.source}`}>
                        <span className={`skill-source-chip ${s.source}`} style={{ width: 14, height: 14, fontSize: 8.5 }}>{s.source === "custom" ? "✱" : "P"}</span>
                        {s.name}
                      </span>
                    ))}
                    {ts.length > 5 && <span className="muted-text">+{ts.length - 5}</span>}
                  </div>
                </div>
                <div className="tool-card-actions">
                  <button className="btn"><Icon name="external" size={12}/> Open homepage</button>
                  <button className="btn">Update…</button>
                </div>
              </div>
            );
          })}
        </div>

        {available.length > 0 && (
          <>
            <div className="section-label" style={{ marginTop: 28 }}>Available — not installed</div>
            <div className="tools-grid">
              {available.map(t => (
                <div key={t.id} className="tool-card tool-card-uninstalled">
                  <div className="tool-card-head">
                    <span className="tool-glyph tool-glyph-md" style={{ background: t.color, opacity: 0.55 }}>{t.glyph}</span>
                    <div className="tool-card-titles">
                      <div className="tool-card-name">{t.name}</div>
                      <div className="muted-text">{t.vendor}</div>
                    </div>
                    <Pill tone="neutral">not installed</Pill>
                  </div>
                  <p className="tool-card-desc">{t.description}</p>
                  <div className="tool-card-actions">
                    <button className="btn btn-primary"><Icon name="plus" size={12}/> Install</button>
                    <button className="btn"><Icon name="external" size={12}/> Learn more</button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

window.ToolsView = ToolsView;
