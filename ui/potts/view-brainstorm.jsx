// Brainstorm view — chat with a PM agent to refine a fuzzy idea into a brief.
// Plan view — read the architect-produced implementation plan.

const { useState: useSB, useRef: useRefSB, useEffect: useESB } = React;

// ────────────────────────────────────────────────────────────────────
// BrainstormView — conversational interface
// ────────────────────────────────────────────────────────────────────
const BrainstormView = ({ project, issues, agents, brainstorms, onSendTurn, onPromote, openIssue, setOpenIssue }) => {
  const candidates = issues.filter(i => i.status === "brainstorm");
  const active = candidates.find(i => i.number === openIssue) || candidates[0];

  const onPick = (n) => setOpenIssue(n);

  return (
    <div className="view view-brainstorm">
      <Topbar
        title="Brainstorm"
        subtitle={`${candidates.length} idea${candidates.length === 1 ? "" : "s"} in conversation — talk it through with a PM agent before code is written`}
        actions={
          <Pill tone="warn"><Icon name="sparkle" size={12}/> Superpowers · Brainstorm Partner</Pill>
        }
      />

      <div className="brainstorm-layout">
        <aside className="brainstorm-list">
          <div className="brainstorm-list-head">
            <span>Open ideas</span>
            <button className="btn btn-ghost btn-sm" disabled><Icon name="plus" size={12}/> New</button>
          </div>
          {candidates.length === 0 && <Empty title="No open ideas" body="Capture a half-formed thought to get started" />}
          {candidates.map((i) => {
            const conv = brainstorms[i.number];
            const last = conv?.turns?.[conv.turns.length - 1];
            const isActive = active && active.number === i.number;
            return (
              <button key={i.number} className={`brainstorm-row ${isActive ? "active" : ""}`} onClick={() => onPick(i.number)}>
                <div className="brainstorm-row-head">
                  <span className="issue-num">#{i.number}</span>
                  <StatusBadge status="brainstorm" />
                </div>
                <div className="brainstorm-row-title">{i.title}</div>
                {last && <div className="brainstorm-row-last muted-text">{last.role === "agent" ? "Maven: " : "You: "}{last.text.split("\n")[0]}</div>}
              </button>
            );
          })}
        </aside>

        <section className="brainstorm-pane">
          {active ? <BrainstormChat issue={active} agents={agents} conversation={brainstorms[active.number]} onSendTurn={onSendTurn} onPromote={onPromote}/> : <Empty title="No idea selected" body="Pick one from the list" />}
        </section>
      </div>
    </div>
  );
};

const BrainstormChat = ({ issue, agents, conversation, onSendTurn, onPromote }) => {
  const pm = agents.find(a => a.id === (conversation?.agent || "pm-1"));
  const [draft, setDraft] = useSB("");
  const [thinking, setThinking] = useSB(false);
  const scrollRef = useRefSB(null);

  useESB(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [conversation?.turns?.length, thinking]);

  const send = () => {
    if (!draft.trim() || thinking) return;
    const text = draft.trim();
    setDraft("");
    onSendTurn(issue.number, { role: "user", t: "just now", text });
    setThinking(true);
    setTimeout(() => {
      onSendTurn(issue.number, { role: "agent", t: "just now", text: agentReply(text) });
      setThinking(false);
    }, 1100 + Math.random() * 500);
  };

  const turns = conversation?.turns || [];

  return (
    <div className="brainstorm-chat">
      <div className="brainstorm-chat-head">
        <div>
          <div className="muted-text" style={{ fontSize: 11.5 }}>#{issue.number} · {issue.author}</div>
          <h2>{issue.title}</h2>
          <div className="brainstorm-chat-meta">
            <Pill tone="warn"><Icon name="sparkle" size={12}/> Brainstorm Partner</Pill>
            {pm && <span className="brainstorm-pm"><Avatar agent={pm} size={20}/> {pm.short}</span>}
            <span className="muted-text" style={{ fontSize: 11.5 }}>{turns.length} turn{turns.length === 1 ? "" : "s"}</span>
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => onPromote(issue.number)} disabled={turns.length < 2}>
          <Icon name="arrow" size={13}/> Promote to plan
        </button>
      </div>

      <div className="brainstorm-stream" ref={scrollRef}>
        {turns.map((turn, idx) => (
          <ChatTurn key={idx} turn={turn} agent={pm} />
        ))}
        {thinking && (
          <div className="chat-turn chat-turn-agent">
            <Avatar agent={pm} size={28}/>
            <div className="chat-bubble chat-bubble-agent">
              <div className="chat-bubble-author">{pm?.short || "Maven"} <span className="muted-text">· thinking</span></div>
              <div className="chat-typing"><span/><span/><span/></div>
            </div>
          </div>
        )}
      </div>

      <div className="brainstorm-composer">
        <textarea
          placeholder={`Tell ${pm?.short || "Maven"} more about it…`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }}
          rows={2}
        />
        <div className="brainstorm-composer-foot">
          <span className="muted-text" style={{ fontSize: 11.5 }}>⌘+Enter to send · Skill: Brainstorm Partner</span>
          <button className="btn btn-primary btn-sm" onClick={send} disabled={!draft.trim() || thinking}>Send</button>
        </div>
      </div>
    </div>
  );
};

const ChatTurn = ({ turn, agent }) => {
  const isUser = turn.role === "user";
  return (
    <div className={`chat-turn ${isUser ? "chat-turn-user" : "chat-turn-agent"}`}>
      {!isUser && <Avatar agent={agent} size={28}/>}
      <div className={`chat-bubble ${isUser ? "chat-bubble-user" : "chat-bubble-agent"}`}>
        <div className="chat-bubble-author">{isUser ? "You" : (agent?.short || "Maven")} <span className="muted-text">· {turn.t}</span></div>
        <div className="chat-bubble-text">{turn.text.split("\n").map((ln, i) => <p key={i}>{renderInline(ln)}</p>)}</div>
      </div>
      {isUser && <div className="chat-user-avatar">You</div>}
    </div>
  );
};

// Render markdown-ish bold (**foo**) and inline code (`foo`)
const renderInline = (text) => {
  const parts = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0, m;
  while ((m = re.exec(text)) != null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={parts.length}>{m[1]}</strong>);
    else if (m[2]) parts.push(<code key={parts.length}>{m[2]}</code>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
};

// Toy "agent" — picks a clarifying response based on the user's text
const agentReply = (text) => {
  const t = text.toLowerCase();
  if (t.includes("?")) return "Good question. Let me reflect that back: are you asking about the **default behaviour**, or the **escape hatch** for advanced users? Those usually want different answers.";
  if (t.length < 40) return "Say more — what does success look like once this lands? Concretely: one user, one scenario, one outcome you'd want to see.";
  if (t.includes("user") || t.includes("customer")) return "Got it. Two follow-ups:\n\n1. **Who's the user holding it wrong today?** New integrators, or experienced ones running into a sharp edge?\n2. **What's the smallest thing that would unblock them?** Sometimes a doc page beats a feature.";
  return "That sharpens it. Two more for the brief:\n\n1. **What can we cut?** If we shipped 70% of this, which 30% is the most expendable?\n2. **What breaks if we get it wrong?** Worst-case is a revert; best-case is silent dead code.";
};

// ────────────────────────────────────────────────────────────────────
// PlanView — read-only structured plan
// ────────────────────────────────────────────────────────────────────
const PlanView = ({ project, issues, agents, plans, openIssue, setOpenIssue, onApprove }) => {
  const candidates = issues.filter(i => i.status === "plan");
  const active = candidates.find(i => i.number === openIssue) || candidates[0];

  return (
    <div className="view view-plan">
      <Topbar
        title="Plan"
        subtitle={`${candidates.length} brief${candidates.length === 1 ? "" : "s"} being planned — architect drafts the spec before dev`}
        actions={<Pill tone="info"><Icon name="sparkle" size={12}/> Superpowers · Plan Writer</Pill>}
      />

      <div className="brainstorm-layout">
        <aside className="brainstorm-list">
          <div className="brainstorm-list-head"><span>Open plans</span></div>
          {candidates.length === 0 && <Empty title="No plans drafted" body="Plans appear here once a brainstorm is promoted" />}
          {candidates.map((i) => {
            const isActive = active && active.number === i.number;
            return (
              <button key={i.number} className={`brainstorm-row ${isActive ? "active" : ""}`} onClick={() => setOpenIssue(i.number)}>
                <div className="brainstorm-row-head">
                  <span className="issue-num">#{i.number}</span>
                  <StatusBadge status="plan"/>
                </div>
                <div className="brainstorm-row-title">{i.title}</div>
                <div className="brainstorm-row-last muted-text">{plans[i.number]?.steps?.length || 0} steps · {plans[i.number]?.risks?.length || 0} risks</div>
              </button>
            );
          })}
        </aside>

        <section className="brainstorm-pane">
          {active ? <PlanDocument issue={active} plan={plans[active.number]} agents={agents} onApprove={onApprove}/> : <Empty title="No plan selected" body="Pick one from the list"/>}
        </section>
      </div>
    </div>
  );
};

const PlanDocument = ({ issue, plan, agents, onApprove }) => {
  const arch = agents.find(a => a.id === (plan?.agent || "arch-1"));
  if (!plan) {
    return <Empty title="Plan not yet drafted" body={`${arch?.short || "Bauer"} is still reading the repo for context.`} />;
  }
  return (
    <div className="plan-doc">
      <div className="plan-doc-head">
        <div>
          <div className="muted-text" style={{ fontSize: 11.5 }}>#{issue.number} · drafted {plan.createdAt}</div>
          <h2>{issue.title}</h2>
          <div className="plan-doc-meta">
            <Pill tone="info"><Icon name="sparkle" size={12}/> Plan Writer</Pill>
            {arch && <span className="brainstorm-pm"><Avatar agent={arch} size={20}/> {arch.short}</span>}
            <Pill tone="success">{plan.status}</Pill>
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => onApprove(issue.number)}>
          <Icon name="check" size={13}/> Approve & queue for dev
        </button>
      </div>

      <div className="plan-doc-body">
        <section className="plan-section">
          <div className="section-label">Summary</div>
          <p>{plan.summary}</p>
        </section>

        <section className="plan-section">
          <div className="section-label">Implementation steps</div>
          <ol className="plan-steps">
            {plan.steps.map((s) => (
              <li key={s.n} className="plan-step">
                <div className="plan-step-num">{s.n}</div>
                <div className="plan-step-body">
                  <div className="plan-step-head">
                    <span className="plan-step-title">{s.title}</span>
                    <Pill tone="neutral">{s.est}</Pill>
                  </div>
                  <div className="plan-step-detail muted-text">{s.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="plan-grid">
          <section className="plan-section">
            <div className="section-label">Risks</div>
            <ul className="plan-list">
              {plan.risks.map((r, i) => <li key={i}><Icon name="dot" size={10}/> {r}</li>)}
            </ul>
          </section>
          <section className="plan-section">
            <div className="section-label">Acceptance</div>
            <ul className="plan-list plan-list-acc">
              {plan.acceptance.map((a, i) => <li key={i}><Icon name="check" size={11}/> {a}</li>)}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};

window.BrainstormView = BrainstormView;
window.PlanView = PlanView;
