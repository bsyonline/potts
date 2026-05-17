import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ProjectInfo, BrainstormMessage, IssueDraft } from '../../../electron/ipc/ipc-types'
import { Topbar } from '../ui'
import { isElectron } from '../../hooks/useIpc'
import { Markdown } from '../markdown'

type Step = 'conversation' | 'plan' | 'drafts'

function extractAgentTextParts(content: string): string[] {
  const raw = (content || '').trim()
  if (!raw) return []
  const parts: string[] = []
  const re = /"text"\s*:\s*"([\s\S]*?)"/g
  let m: RegExpExecArray | null = re.exec(raw)
  while (m) {
    const segment = m[1] ?? ''
    try {
      const decoded = JSON.parse(`"${segment.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`) as string
      if (decoded.trim()) parts.push(decoded.trim())
    } catch {
      if (segment.trim()) parts.push(segment.trim())
    }
    m = re.exec(raw)
  }
  return parts
}

function sanitizeAgentContent(content: string): string {
  const raw = (content || '').trim()
  if (!raw) return raw
  // If the content has no envelope markers, it's already plain text — return as-is.
  if (!raw.includes('"type"') && !raw.includes('step_start') && !raw.includes('"text"')) return raw
  const parts = extractAgentTextParts(raw)
  return parts.length > 0 ? parts.join('\n\n') : raw
}

// Streaming-only: returns extracted text or empty string. Never echoes raw
// protocol noise (step_start envelopes, skill_selected= log lines, etc.).
function sanitizeAgentStream(content: string): string {
  return extractAgentTextParts(content).join('\n\n')
}

export function BrainstormView({ project }: { project: ProjectInfo }) {
  const [sessionId, setSessionId] = useState('')
  const [messages, setMessages] = useState<BrainstormMessage[]>([])
  const [input, setInput] = useState('')
  const [planVersion, setPlanVersion] = useState<number | null>(null)
  const [planMarkdown, setPlanMarkdown] = useState('')
  const [drafts, setDrafts] = useState<IssueDraft[]>([])
  const [busy, setBusy] = useState(false)
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [planError, setPlanError] = useState('')
  const [creating, setCreating] = useState(false)
  const [resultText, setResultText] = useState('')
  const [step, setStep] = useState<Step>('conversation')
  const [streamingRaw, setStreamingRaw] = useState('')
  const chatRef = useRef<HTMLDivElement>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const composingRef = useRef(false)

  useEffect(() => {
    const ta = inputRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'
  }, [input])

  const streamingDisplay = useMemo(() => sanitizeAgentStream(streamingRaw), [streamingRaw])

  const canGeneratePlan = messages.length > 0

  useLayoutEffect(() => {
    if (step !== 'conversation') return
    const el = chatRef.current
    if (el) el.scrollTop = el.scrollHeight
    chatEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, busy, step, streamingDisplay])

  const loadSession = async () => {
    if (!isElectron) return
    const data = await window.potts.getBrainstormSession(project.id)
    setSessionId(data.session.sessionId)
    setMessages(data.messages)
    if (data.latestPlan) {
      setPlanVersion(data.latestPlan.version)
      setPlanMarkdown(data.latestPlan.planMarkdown)
      const rows = await window.potts.listIssueDrafts(project.id, data.session.sessionId, data.latestPlan.version)
      setDrafts(rows)
      setStep(rows.length > 0 ? 'drafts' : 'plan')
    } else {
      setPlanVersion(null)
      setPlanMarkdown('')
      setDrafts([])
      setStep('conversation')
    }
  }

  useEffect(() => { void loadSession() }, [project.id])

  const send = async () => {
    if (!input.trim() || !sessionId) return
    const text = input.trim()
    setInput('')
    await window.potts.appendBrainstormMessage(project.id, text)
    setMessages((prev) => [...prev, { id: Date.now(), sessionId, role: 'user', content: text, ts: new Date().toISOString() }])
    setBusy(true)
    setStreamingRaw('')
    const unsubscribe = isElectron
      ? window.potts.onBrainstormChunk((event) => {
          if (event.sessionId !== sessionId) return
          setStreamingRaw((prev) => prev + event.chunk)
        })
      : () => {}
    try {
      const r = await window.potts.runBrainstormTurn(project.id, sessionId)
      setMessages((prev) => [...prev, { id: Date.now() + 1, sessionId, role: 'agent', content: r.reply, ts: new Date().toISOString() }])
    } finally {
      unsubscribe()
      setStreamingRaw('')
      setBusy(false)
    }
  }

  const generatePlan = async () => {
    if (!sessionId || generatingPlan || busy) return
    setGeneratingPlan(true)
    setPlanError('')
    try {
      const r = await window.potts.generatePlanFromBrainstorm(project.id, sessionId)
      setPlanVersion(r.version)
      setPlanMarkdown(r.planMarkdown)
      const rows = await window.potts.listIssueDrafts(project.id, sessionId, r.version)
      setDrafts(rows)
      setStep('plan')
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err))
    } finally {
      setGeneratingPlan(false)
    }
  }

  const draftRows = useMemo(() => drafts.map((d, i) => ({ ...d, idxLocal: i })), [drafts])

  const updateDraft = (i: number, patch: Partial<IssueDraft>) => {
    setDrafts((prev) => prev.map((d, idx) => idx === i ? { ...d, ...patch } : d))
  }

  const createIssues = async () => {
    setCreating(true)
    setResultText('')
    try {
      const res = await window.potts.createIssuesFromDrafts(project.id, drafts.map((d) => ({ draftId: d.id, title: d.title, body: d.body, labels: d.labels })))
      const ok = res.filter((r) => r.ok).length
      const fail = res.length - ok
      setResultText(`Created ${ok}, failed ${fail}`)
      if (planVersion != null) {
        const rows = await window.potts.listIssueDrafts(project.id, sessionId, planVersion)
        setDrafts(rows)
      }
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <Topbar title="Brainstorm" subtitle="Chat with brainstorm agent, then generate plan and sync GitHub issues" />
      <div className="brainstorm-root">
        <div className="brainstorm-stepper">
          <button className={`btn ${step === 'conversation' ? 'btn-primary' : ''}`} onClick={() => setStep('conversation')}>Conversation</button>
          <button className={`btn ${step === 'plan' ? 'btn-primary' : ''}`} disabled={planVersion == null} onClick={() => setStep('plan')}>Plan</button>
          <button className={`btn ${step === 'drafts' ? 'btn-primary' : ''}`} disabled={drafts.length === 0} onClick={() => setStep('drafts')}>Issue Drafts</button>
        </div>

        {step === 'conversation' && (
          <section className="brainstorm-section">
            <div className="brainstorm-chat" ref={chatRef}>
              {messages.map((m) => (
                <div key={`${m.id}-${m.ts}`} className={`brainstorm-msg ${m.role === 'user' ? 'user' : 'agent'}`}>
                  <div className="brainstorm-msg-role">{m.role === 'user' ? 'You' : 'Brainstorm Agent'}</div>
                  <div className="brainstorm-msg-body">
                    {m.role === 'agent'
                      ? <Markdown source={sanitizeAgentContent(m.content)} />
                      : m.content.split('\n').map((ln, idx) => <p key={idx} style={{ margin: 0 }}>{ln || ' '}</p>)
                    }
                  </div>
                </div>
              ))}
              {busy && (
                <div className="brainstorm-msg agent">
                  <div className="brainstorm-msg-role">Brainstorm Agent · streaming</div>
                  <div className="brainstorm-msg-body">
                    {streamingDisplay ? <Markdown source={streamingDisplay} /> : '…'}
                  </div>
                </div>
              )}
              {generatingPlan && (
                <div className="brainstorm-msg agent">
                  <div className="brainstorm-msg-role">Planner · generating plan</div>
                  <div className="brainstorm-msg-body">Drafting plan and issue list…</div>
                </div>
              )}
              {planError && (
                <div className="brainstorm-msg agent" style={{ borderColor: 'var(--danger, #c33)', background: 'color-mix(in oklch, var(--danger, #c33) 6%, transparent)' }}>
                  <div className="brainstorm-msg-role">Plan generation failed</div>
                  <div className="brainstorm-msg-body">{planError}</div>
                </div>
              )}
              <div ref={chatEndRef} aria-hidden="true" />
            </div>
            <div className="brainstorm-input-row">
              <textarea
                ref={inputRef}
                className="field brainstorm-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Describe requirement... (Enter to send, Shift+Enter for newline)"
                rows={1}
                onCompositionStart={() => { composingRef.current = true }}
                onCompositionEnd={() => { setTimeout(() => { composingRef.current = false }, 0) }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  const composing = composingRef.current
                    || (e.nativeEvent as { isComposing?: boolean })?.isComposing
                    || (e as unknown as { isComposing?: boolean }).isComposing
                    || e.keyCode === 229
                  if (composing) return
                  if (e.shiftKey) return  // newline
                  e.preventDefault()
                  void send()
                }}
              />
              <button className="btn btn-primary" disabled={busy || generatingPlan} onClick={() => void send()}>Send</button>
              <button className="btn" disabled={!canGeneratePlan || busy || generatingPlan} onClick={() => void generatePlan()}>
                {generatingPlan ? 'Generating…' : 'Generate Plan'}
              </button>
            </div>
          </section>
        )}

        {step === 'plan' && (
          <section className="brainstorm-section">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Version: {planVersion ?? '-'}</div>
              <button className="btn" disabled={!canGeneratePlan || busy || generatingPlan} onClick={() => void generatePlan()}>
                {generatingPlan ? 'Regenerating…' : 'Regenerate'}
              </button>
              <button className="btn btn-primary" disabled={drafts.length === 0} onClick={() => setStep('drafts')}>Go To Drafts</button>
            </div>
            <div className="brainstorm-plan">
              <Markdown source={planMarkdown} emptyText="No plan yet" />
            </div>
          </section>
        )}

        {step === 'drafts' && (
          <section className="brainstorm-section">
            <div className="draft-list">
              {draftRows.map((d, i) => (
                <article key={d.id || i} className="draft-card">
                  <header className="draft-card-head">
                    <span className="draft-card-index">Draft #{i + 1}</span>
                    {d.githubIssueNumber ? (
                      <span className="draft-card-synced">✓ Synced as #{d.githubIssueNumber}</span>
                    ) : (
                      <span className="draft-card-pending">Pending</span>
                    )}
                  </header>
                  <input
                    className="field draft-card-title"
                    value={d.title}
                    onChange={(e) => updateDraft(i, { title: e.target.value })}
                    placeholder="Issue title"
                  />
                  <textarea
                    className="field draft-card-body"
                    value={d.body}
                    onChange={(e) => updateDraft(i, { body: e.target.value })}
                    placeholder="Issue body / description"
                  />
                  <div className="draft-card-labels-row">
                    <div className="draft-card-label-chips">
                      {d.labels.length === 0
                        ? <span className="draft-card-labels-empty">No labels</span>
                        : d.labels.map((l, idx) => <span key={`${l}-${idx}`} className="draft-card-chip">{l}</span>)
                      }
                    </div>
                    <input
                      className="field draft-card-labels-input"
                      value={d.labels.join(', ')}
                      onChange={(e) => updateDraft(i, { labels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
                      placeholder="Comma-separated labels"
                    />
                  </div>
                </article>
              ))}
            </div>
            <div className="draft-actions">
              <button className="btn" onClick={() => setStep('plan')}>Back to Plan</button>
              <button className="btn btn-primary" disabled={!drafts.length || creating} onClick={() => void createIssues()}>
                {creating ? 'Creating…' : `Create ${drafts.length} Issue${drafts.length === 1 ? '' : 's'} on GitHub`}
              </button>
              {resultText ? <span className="draft-actions-result">{resultText}</span> : null}
            </div>
          </section>
        )}
      </div>
    </>
  )
}
