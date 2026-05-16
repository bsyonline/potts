// Orchestra — main app shell. Wires data + simulation + views.
const { useState: useS, useEffect: useE, useMemo: useM } = React;

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "agentCount": 5,
  "speed": 4,
  "sidebarLayout": "default"
}/*EDITMODE-END*/;

const App = () => {
  const data = window.OrchestraData;
  const projects = data.SEED_PROJECTS;
  const [activeProjectId, setActiveProjectId] = useS(projects[0].id);
  const [view, setView] = useS("pipeline");
  const [running, setRunning] = useS(true);
  const [selectedIssue, setSelectedIssue] = useS(null);
  const [reviewIssue, setReviewIssue] = useS(null);

  const [tweaks, setTweak] = window.useTweaks(TWEAK_DEFAULTS);
  const [agentSkills, setAgentSkills] = useS(() => {
    try { const v = localStorage.getItem("potts.agentSkills"); if (v) return JSON.parse(v); } catch {}
    return window.OrchestraData.SEED_AGENT_SKILLS;
  });
  const [skills, setSkills] = useS(() => {
    try { const v = localStorage.getItem("potts.skills"); if (v) return JSON.parse(v); } catch {}
    return window.OrchestraData.SEED_SKILLS;
  });
  React.useEffect(() => { try { localStorage.setItem("potts.skills", JSON.stringify(skills)); } catch {} }, [skills]);
  React.useEffect(() => { try { localStorage.setItem("potts.agentSkills", JSON.stringify(agentSkills)); } catch {} }, [agentSkills]);
  const [brainstorms, setBrainstorms] = useS(window.OrchestraData.SEED_BRAINSTORMS);
  const [plans, setPlans] = useS(window.OrchestraData.SEED_PLANS);
  const [openBrainstorm, setOpenBrainstorm] = useS(null);
  const [openPlan, setOpenPlan] = useS(null);
  const onToggleAgentSkill = (agentId, skillId) => {
    setAgentSkills(prev => {
      const cur = prev[agentId] || [];
      const next = cur.includes(skillId) ? cur.filter(s => s !== skillId) : [...cur, skillId];
      return { ...prev, [agentId]: next };
    });
  };
  const activeProject = projects.find(p => p.id === activeProjectId) || projects[0];

  // Keep a separate simulation state per project — but simplest is to
  // re-derive a sim for the active project. For variety, we cap the
  // active agents to those enabled on this project.
  const projectAgents = useM(() => {
    const all = data.SEED_AGENTS;
    const enabled = activeProject.enabledAgents;
    return all.filter(a => enabled.includes(a.id));
  }, [activeProjectId]);

  const agents = useM(() => {
    const n = Math.max(2, Math.min(projectAgents.length, tweaks.agentCount || 4));
    const scheduler = projectAgents.find(a => a.role === "Scheduler");
    const devs = projectAgents.filter(a => a.role === "Developer");
    const revs = projectAgents.filter(a => a.role === "Reviewer");
    const half = Math.ceil(n / 2);
    const nDevs = Math.min(devs.length, Math.max(1, half));
    const nRevs = Math.min(revs.length, Math.max(1, n - nDevs));
    return [scheduler, ...devs.slice(0, nDevs), ...revs.slice(0, nRevs)].filter(Boolean);
  }, [tweaks.agentCount, projectAgents]);

  const sim = window.useSimulation(activeProject, agents, { running, speed: tweaks.speed || 1 });

  const onOpenIssue = (issue) => { setSelectedIssue(issue.number); setView("issues"); };
  const onOpenReview = (issue) => { setReviewIssue(issue); setView("review"); };
  const onOpenBrainstorm = (issue) => { setOpenBrainstorm(issue.number); setView("brainstorm"); };
  const onOpenPlan = (issue) => { setOpenPlan(issue.number); setView("plan"); };

  const onSendBrainstormTurn = (number, turn) => {
    setBrainstorms(prev => ({
      ...prev,
      [number]: {
        ...(prev[number] || { issue: number, agent: "pm-1", turns: [] }),
        turns: [...((prev[number] && prev[number].turns) || []), turn],
      },
    }));
  };
  const onPromoteToPlan = (number) => {
    sim.setIssues(prev => prev.map(i => i.number === number ? { ...i, status: "plan", assignee: "arch-1" } : i));
    setView("plan");
    setOpenPlan(number);
  };
  const onApprovePlan = (number) => {
    sim.setIssues(prev => prev.map(i => i.number === number ? { ...i, status: "queued", assignee: null } : i));
    setView("pipeline");
  };

  const lastEvent = sim.activity[0];

  return (
    <WindowChrome title={`Orchestra — ${activeProject.name}`}>
      <div className="app-shell">
        <Sidebar
          view={view}
          setView={setView}
          projects={projects}
          activeProjectId={activeProjectId}
          setActiveProjectId={(id) => { setActiveProjectId(id); setReviewIssue(null); setSelectedIssue(null); }}
          runState={{ running, speed: tweaks.speed }}
          onToggleRun={() => setRunning(r => !r)}
          sidebarLayout={tweaks.sidebarLayout}
        />
        <main className="app-main">
          {view === "projects" && (
            <ProjectsView
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={(id) => { setActiveProjectId(id); setView("pipeline"); }}
            />
          )}
          {view === "pipeline" && (
            <PipelineView
              project={activeProject}
              issues={sim.issues}
              agents={sim.agentState}
              totalProgress={sim.totalProgress}
              currentStepText={sim.currentStepText}
              onOpenIssue={onOpenIssue}
              onOpenReview={onOpenReview}
              onOpenBrainstorm={onOpenBrainstorm}
              onOpenPlan={onOpenPlan}
            />
          )}
          {view === "brainstorm" && (
            <BrainstormView
              project={activeProject}
              issues={sim.issues}
              agents={sim.agentState}
              brainstorms={brainstorms}
              onSendTurn={onSendBrainstormTurn}
              onPromote={onPromoteToPlan}
              openIssue={openBrainstorm}
              setOpenIssue={setOpenBrainstorm}
            />
          )}
          {view === "plan" && (
            <PlanView
              project={activeProject}
              issues={sim.issues}
              agents={sim.agentState}
              plans={plans}
              openIssue={openPlan}
              setOpenIssue={setOpenPlan}
              onApprove={onApprovePlan}
            />
          )}
          {view === "issues" && (
            <IssuesView
              project={activeProject}
              issues={sim.issues}
              agents={sim.agentState}
              selectedIssue={selectedIssue}
              setSelectedIssue={setSelectedIssue}
              onOpenReview={onOpenReview}
            />
          )}
          {view === "review" && (
            <ReviewView
              project={activeProject}
              issue={reviewIssue || sim.issues.find(i => i.status === "in-review" || i.status === "review")}
              issues={sim.issues}
              agents={sim.agentState}
            />
          )}
          {view === "activity" && <ActivityView project={activeProject} activity={sim.activity} agents={sim.agentState} />}
          {view === "agents" && <AgentsView project={activeProject} agents={sim.agentState} issues={sim.issues} agentSkills={agentSkills} />}
          {view === "skills" && <SkillsView agents={sim.agentState.filter(a => projectAgents.some(p => p.id === a.id))} agentSkills={agentSkills} onToggleAgentSkill={onToggleAgentSkill} skills={skills} setSkills={setSkills} />}
          {view === "tools" && <ToolsView skills={skills} />}
          {view === "settings" && <SettingsView project={activeProject} />}
        </main>

        {lastEvent && running && (
          <div className="toast" key={lastEvent.text + (lastEvent._ts || 0)}>
            <span className={`activity-glyph activity-${lastEvent.kind}`}><Icon name="dot" size={10}/></span>
            <span className="toast-text">{lastEvent.text}</span>
          </div>
        )}
      </div>

      <window.TweaksPanel title="Tweaks">
        <window.TweakSection label="Workflow" />
        <window.TweakSlider label="Simulation speed" value={tweaks.speed} min={1} max={12} step={1} unit="×" onChange={(v) => setTweak("speed", v)} />
        <window.TweakSlider label="Agent count" value={tweaks.agentCount} min={2} max={5} step={1} onChange={(v) => setTweak("agentCount", v)} />
        <window.TweakSection label="Layout" />
        <window.TweakRadio label="Sidebar" value={tweaks.sidebarLayout} options={["default", "compact"]} onChange={(v)=>setTweak("sidebarLayout", v)} />
      </window.TweaksPanel>
    </WindowChrome>
  );
};

ReactDOM.createRoot(document.getElementById("root")).render(<App/>);
