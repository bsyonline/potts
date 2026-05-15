// Simulation engine — drives the "live workflow" feel
// Stages an issue moves through: queued → dev → review → fixing → review → merged

const { useState: useStateSim, useEffect: useEffectSim, useRef: useRefSim, useCallback: useCallbackSim } = React;

// Step recipes per phase. Each step has a duration weight, label, and what
// actor performs it. Durations are scaled by run speed.
const PHASE_STEPS = {
  brainstorm: [
    { actor: "pm",   text: () => `reading the rough idea`,                            tick: 0.8 },
    { actor: "pm",   text: () => `asking 3 clarifying questions`,                     tick: 1.2 },
    { actor: "pm",   text: () => `summarising into a brief`,                          tick: 1.0 },
    { actor: "pm",   text: () => `handing off to architect`,                          tick: 0.5 },
  ],
  plan: [
    { actor: "arch", text: () => `reading repo for context`,                          tick: 1.0 },
    { actor: "arch", text: () => `drafting steps + acceptance criteria`,              tick: 1.2 },
    { actor: "arch", text: () => `flagging risks`,                                    tick: 0.8 },
    { actor: "arch", text: () => `posting plan; queuing for dev`,                     tick: 0.5 },
  ],
  dev: [
    { actor: "dev",  text: (i) => `assigned #${i.number}`,                            tick: 0.5 },
    { actor: "dev",  text: (i) => `reading issue and exploring repo`,                  tick: 1.0 },
    { actor: "dev",  text: (i) => `created branch ${i.branch || "agent/issue-" + i.number}`, tick: 0.8 },
    { actor: "dev",  text: () => `writing failing tests`,                              tick: 1.2 },
    { actor: "dev",  text: () => `implementing fix`,                                   tick: 1.4 },
    { actor: "dev",  text: () => `running test suite locally`,                         tick: 1.0 },
    { actor: "dev",  text: (i) => `pushing branch and opening PR #${i.pr || (i.number + 176)}`, tick: 0.6 },
    { actor: "ci",   text: () => `CI passed (1m 47s)`,                                 tick: 1.2 },
  ],
  review: [
    { actor: "rev",  text: (i) => `reading PR #${i.pr || (i.number + 176)}`,           tick: 1.0 },
    { actor: "rev",  text: () => `checking test coverage`,                             tick: 0.9 },
    { actor: "rev",  text: () => `inspecting diff for edge cases`,                     tick: 1.1 },
    { actor: "rev",  text: () => `posting 2 inline comments`,                          tick: 0.7 },
    { actor: "rev",  text: () => `requesting changes`,                                 tick: 0.4 },
  ],
  fixing: [
    { actor: "dev",  text: () => `reading review comments`,                            tick: 0.6 },
    { actor: "dev",  text: () => `tightening parsing logic`,                           tick: 1.1 },
    { actor: "dev",  text: () => `addressing inline comments`,                         tick: 0.9 },
    { actor: "dev",  text: () => `pushing fix commits`,                                tick: 0.5 },
    { actor: "ci",   text: () => `CI passed (1m 22s)`,                                 tick: 1.0 },
  ],
  reviewAgain: [
    { actor: "rev",  text: () => `re-reviewing changes`,                               tick: 0.9 },
    { actor: "rev",  text: () => `marking comments resolved`,                          tick: 0.5 },
    { actor: "rev",  text: () => `approving PR`,                                       tick: 0.4 },
    { actor: "rev",  text: (i) => `merging PR #${i.pr || (i.number + 176)} and closing #${i.number}`, tick: 0.6 },
  ],
};

const PHASE_ORDER = ["dev", "review", "fixing", "reviewAgain"];

// Status the issue should display while in each phase
const PHASE_STATUS = {
  brainstorm: "brainstorm",
  plan: "plan",
  dev: "dev",
  review: "review",
  fixing: "fixing",
  reviewAgain: "review",
};

const useSimulation = (project, agents, { running, speed }) => {
  const initialIssues = project.issues;
  const projectId = project.id;
  const [issues, setIssues] = useStateSim(initialIssues);
  const [activity, setActivity] = useStateSim((project.events || []).slice().reverse());
  const [agentState, setAgentState] = useStateSim(() => agents.map(a => ({ ...a })));
  const issuesRef = useRefSim(initialIssues);
  useEffectSim(() => { issuesRef.current = issues; }, [issues]);
  // Map: issueNumber -> { phase, stepIdx, progress (0..1), devId, revId }
  const runtimes = useRefSim({});
  const tickRef = useRefSim(null);
  // When project changes, reset state
  const isFirstRun = useRefSim(true);
  useEffectSim(() => {
    if (isFirstRun.current) { isFirstRun.current = false; return; }
    setIssues(project.issues);
    setActivity((project.events || []).slice().reverse());
    setAgentState(agents.map(a => ({ ...a })));
    runtimes.current = {};
  }, [projectId]);

  const pushActivity = useCallbackSim((evt) => {
    setActivity((prev) => [{ ...evt, t: "just now", _ts: Date.now() }, ...prev].slice(0, 200));
  }, []);

  const setIssue = useCallbackSim((number, updater) => {
    setIssues((prev) => prev.map((i) => i.number === number ? { ...i, ...(typeof updater === "function" ? updater(i) : updater) } : i));
  }, []);

  const setAgentBusy = useCallbackSim((id, busy, issueNumber) => {
    setAgentState((prev) => prev.map((a) => a.id === id ? { ...a, busy, currentIssue: busy ? issueNumber : null } : a));
  }, []);

  // Initialize runtimes for issues already mid-flight
  useEffectSim(() => {
    initialIssues.forEach((i) => {
      if (i.status === "dev" && !runtimes.current[i.number]) {
        runtimes.current[i.number] = { phase: "dev", stepIdx: 4, progress: 0.4, devId: i.assignee };
      }
      if ((i.status === "review" || i.status === "in-review") && !runtimes.current[i.number]) {
        runtimes.current[i.number] = { phase: "review", stepIdx: 3, progress: 0.6, devId: i.assignee, revId: i.reviewer };
      }
    });
  }, []);

  useEffectSim(() => {
    if (!running) return;
    const intervalMs = 200;
    tickRef.current = setInterval(() => {
      // 1) Try to start work on queued issues if dev capacity allows
      setIssues((prev) => {
        const next = prev.map((x) => ({ ...x }));
        const busyDevs = new Set(Object.values(runtimes.current).filter(r => r.phase === "dev" || r.phase === "fixing").map(r => r.devId));
        const freeDevs = agents.filter(a => a.role === "Developer" && !busyDevs.has(a.id));
        for (const issue of next) {
          if (issue.status === "queued" && freeDevs.length > 0) {
            const dev = freeDevs.shift();
            issue.assignee = dev.id;
            issue.status = "dev";
            issue.pr = issue.pr || (issue.number + 176);
            issue.branch = issue.branch || `agent/issue-${issue.number}`;
            runtimes.current[issue.number] = { phase: "dev", stepIdx: 0, progress: 0, devId: dev.id };
            setAgentBusy(dev.id, true, issue.number);
            pushActivity({ kind: "assign", actor: "scheduler", issue: issue.number, text: `assigned #${issue.number} to ${agents.find(a=>a.id===dev.id)?.short || dev.id}` });
            break; // assign one per tick to keep activity readable
          }
        }
        return next;
      });

      // 2) Advance each running issue
      Object.entries(runtimes.current).forEach(([numStr, rt]) => {
        const number = Number(numStr);
        const stepList = PHASE_STEPS[rt.phase];
        if (!stepList) return;
        const step = stepList[rt.stepIdx];
        if (!step) return;

        const inc = (intervalMs / 1000) / (step.tick * 2.0); // bigger tick = slower
        rt.progress += inc * speed;

        if (rt.progress >= 1) {
          // step complete — log activity, advance
          const issueRef = issuesRef.current.find(p => p.number === number) || { number, branch: `agent/issue-${number}`, pr: number + 176 };
          let actorId;
          if (step.actor === "dev") actorId = rt.devId;
          else if (step.actor === "rev") actorId = rt.revId;
          else actorId = "ci";
          pushActivity({ kind: step.actor === "ci" ? "ci" : (rt.phase === "review" || rt.phase === "reviewAgain" ? "review" : "commit"), actor: actorId, issue: number, text: step.text(issueRef) });

          rt.stepIdx += 1;
          rt.progress = 0;

          // phase complete?
          if (rt.stepIdx >= stepList.length) {
            const orderIdx = PHASE_ORDER.indexOf(rt.phase);
            const nextPhase = PHASE_ORDER[orderIdx + 1];
            if (!nextPhase) {
              // merged
              setIssue(number, { status: "merged", mergedAt: "just now" });
              setAgentBusy(rt.devId, false);
              if (rt.revId) setAgentBusy(rt.revId, false);
              pushActivity({ kind: "merge", actor: rt.revId || "scheduler", issue: number, text: `merged PR #${issueRef.pr} — closed #${number}` });
              delete runtimes.current[number];
            } else {
              if (nextPhase === "review" || nextPhase === "reviewAgain") {
                // pick a reviewer
                let revId = rt.revId;
                if (!revId) {
                  const busyRevs = new Set(Object.values(runtimes.current).filter(r => r.phase === "review" || r.phase === "reviewAgain").map(r => r.revId).filter(Boolean));
                  const freeRev = agents.find(a => a.role === "Reviewer" && !busyRevs.has(a.id));
                  revId = freeRev?.id || agents.find(a => a.role === "Reviewer")?.id;
                  rt.revId = revId;
                  setAgentBusy(revId, true, number);
                  pushActivity({ kind: "assign", actor: "scheduler", issue: number, text: `assigned review to ${agents.find(a=>a.id===revId)?.short || revId}` });
                }
                setIssue(number, { status: PHASE_STATUS[nextPhase], reviewer: revId });
              } else if (nextPhase === "fixing") {
                setIssue(number, { status: "fixing" });
              }
              rt.phase = nextPhase;
              rt.stepIdx = 0;
              rt.progress = 0;
            }
          }
        }
      });
    }, intervalMs);
    return () => clearInterval(tickRef.current);
  }, [running, speed, agents, pushActivity, setIssue, setAgentBusy]);

  const totalProgress = (issueNumber) => {
    const rt = runtimes.current[issueNumber];
    if (!rt) return null;
    const phaseIdx = PHASE_ORDER.indexOf(rt.phase);
    const total = PHASE_ORDER.reduce((acc, p) => acc + PHASE_STEPS[p].length, 0);
    let done = 0;
    for (let i = 0; i < phaseIdx; i++) done += PHASE_STEPS[PHASE_ORDER[i]].length;
    done += rt.stepIdx + rt.progress;
    return Math.min(1, done / total);
  };

  const currentStepText = (issueNumber) => {
    const rt = runtimes.current[issueNumber];
    if (!rt) return null;
    const step = PHASE_STEPS[rt.phase]?.[rt.stepIdx];
    if (!step) return null;
    const issue = issuesRef.current.find(p => p.number === issueNumber) || { number: issueNumber };
    return { text: step.text(issue), actor: step.actor, progress: rt.progress, phase: rt.phase };
  };

  return { issues, setIssues, activity, agentState, totalProgress, currentStepText };
};

window.useSimulation = useSimulation;
window.PHASE_STEPS = PHASE_STEPS;
window.PHASE_ORDER = PHASE_ORDER;
