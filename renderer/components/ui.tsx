import React from 'react'
import { getAgentAvatarColor } from './agent-avatar-color'

// ── Icons ─────────────────────────────────────────────────────────
export const Icon = ({ name, size = 16, className = '', style }: { name: string; size?: number; className?: string; style?: React.CSSProperties }) => {
  const paths: Record<string, React.ReactNode> = {
    pipeline: <><circle cx="3.5" cy="8" r="1.5"/><circle cx="12.5" cy="8" r="1.5"/><path d="M5 8h6"/></>,
    issue: <><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/></>,
    pr: <><circle cx="4" cy="3.5" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="12.5" r="1.5"/><path d="M4 5v6"/><path d="M12 11V7a3 3 0 0 0-3-3H7"/><path d="M9 6 7 4l2-2"/></>,
    activity: <><path d="M1.5 8h3l2-5 3 10 2-5h3"/></>,
    agents: <><circle cx="6" cy="6" r="2.5"/><path d="M1.5 13c0-2.2 2-4 4.5-4s4.5 1.8 4.5 4"/><circle cx="11.5" cy="5" r="1.8"/><path d="M14.5 11c0-1.8-1.3-3-3-3"/></>,
    settings: <><circle cx="8" cy="8" r="2"/><path d="M8 1.5v2M8 12.5v2M14.5 8h-2M3.5 8h-2M12.6 3.4l-1.4 1.4M4.8 11.2 3.4 12.6M12.6 12.6l-1.4-1.4M4.8 4.8 3.4 3.4"/></>,
    play: <><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></>,
    square: <><rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor"/></>,
    pause: <><rect x="3.5" y="3" width="3" height="10" fill="currentColor"/><rect x="9.5" y="3" width="3" height="10" fill="currentColor"/></>,
    plus: <><path d="M8 3v10M3 8h10"/></>,
    check: <><path d="m3 8 3.5 3.5L13 5"/></>,
    x: <><path d="m4 4 8 8M12 4l-8 8"/></>,
    chevron: <><path d="m6 4 4 4-4 4"/></>,
    chevronDown: <><path d="m4 6 4 4 4-4"/></>,
    dot: <><circle cx="8" cy="8" r="3" fill="currentColor"/></>,
    branch: <><circle cx="4" cy="3.5" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="6" r="1.5"/><path d="M4 5v6"/><path d="M12 7.5v1A3 3 0 0 1 9 11.5H4"/></>,
    merge: <><circle cx="4" cy="3.5" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="12.5" r="1.5"/><path d="M4 5v6"/><path d="M4 5a4 4 0 0 0 4 4h1.5"/><path d="M12 11V9"/></>,
    comment: <><path d="M2.5 3.5h11v7h-5l-3 2.5v-2.5h-3z"/></>,
    clock: <><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/></>,
    sparkle: <><path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"/></>,
    file: <><path d="M3.5 1.5h6L13 5v9.5h-9.5z"/><path d="M9.5 1.5V5h3.5"/></>,
    search: <><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></>,
    bell: <><path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z"/><path d="M6.5 13a1.5 1.5 0 0 0 3 0"/></>,
    refresh: <><path d="M13.5 7a5.5 5.5 0 0 0-10-2"/><path d="M2.5 9a5.5 5.5 0 0 0 10 2"/><path d="M11 5h2.5V2.5M5 11H2.5v2.5"/></>,
    arrow: <><path d="M3 8h10M9 4l4 4-4 4"/></>,
    star: <><path d="m8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.2L8 11.5l-3.7 1.9.8-4.2L2 6.3l4.2-.5z"/></>,
    eye: <><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/></>,
    trash: <><path d="M3 4.5h10M6 4.5V3h4v1.5M5.5 4.5v7.5h5V4.5"/><path d="M7 7v3M9 7v3"/></>,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} style={style}>
      {paths[name] ?? null}
    </svg>
  )
}

// ── Avatar ────────────────────────────────────────────────────────
export interface AgentLike { avatar?: string; color?: string; name?: string }

export const Avatar = ({ agent, size = 22, ring = false }: { agent?: AgentLike | null; size?: number; ring?: boolean }) => {
  if (!agent) {
    return <div style={{ width: size, height: size, borderRadius: 999, background: 'var(--surface-2)', color: 'var(--text-3)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.45, fontWeight: 600, border: '1px dashed var(--line-2)' }}>?</div>
  }

  const avatarColor = agent.color || getAgentAvatarColor(agent.name || agent.avatar)

  return (
    <div title={agent.name} style={{
      width: size, height: size, borderRadius: 999,
      background: avatarColor,
      color: 'white',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.46, fontWeight: 600, letterSpacing: 0.2,
      boxShadow: ring ? `0 0 0 2px var(--bg), 0 0 0 3px ${avatarColor}` : 'none',
      flexShrink: 0,
    }}>
      {agent.avatar}
    </div>
  )
}

// ── Pill ──────────────────────────────────────────────────────────
type PillTone = 'neutral' | 'accent' | 'success' | 'warn' | 'danger' | 'info' | 'purple'

const TONES: Record<PillTone, { bg: string; fg: string; bd: string }> = {
  neutral: { bg: 'var(--surface-2)', fg: 'var(--text-2)', bd: 'var(--line-1)' },
  accent:  { bg: 'color-mix(in oklch, var(--accent) 12%, white)', fg: 'var(--accent-strong)', bd: 'color-mix(in oklch, var(--accent) 25%, white)' },
  success: { bg: 'oklch(96% 0.04 145)', fg: 'oklch(40% 0.13 145)', bd: 'oklch(88% 0.07 145)' },
  warn:    { bg: 'oklch(96% 0.05 75)',  fg: 'oklch(42% 0.13 65)',  bd: 'oklch(88% 0.10 75)'  },
  danger:  { bg: 'oklch(96% 0.04 25)',  fg: 'oklch(45% 0.15 25)',  bd: 'oklch(88% 0.08 25)'  },
  info:    { bg: 'oklch(96% 0.03 245)', fg: 'oklch(42% 0.13 250)', bd: 'oklch(88% 0.07 245)' },
  purple:  { bg: 'oklch(96% 0.04 295)', fg: 'oklch(42% 0.14 295)', bd: 'oklch(88% 0.08 295)' },
}

export const Pill = ({ children, tone = 'neutral', style, ...rest }: {
  children: React.ReactNode; tone?: PillTone; style?: React.CSSProperties; [k: string]: unknown
}) => {
  const t = TONES[tone] ?? TONES.neutral
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 5, fontSize: 11.5, fontWeight: 500, lineHeight: 1.4, background: t.bg, color: t.fg, border: `1px solid ${t.bd}`, whiteSpace: 'nowrap', ...style }} {...rest}>{children}</span>
  )
}

export const labelTone = (label: string): PillTone => {
  const m: Record<string, PillTone> = { bug: 'danger', p1: 'danger', p2: 'warn', p3: 'neutral', feature: 'accent', api: 'info', types: 'purple', docs: 'info', perf: 'warn', chore: 'neutral', ci: 'neutral', retry: 'info', 'priority:high': 'danger', 'priority:medium': 'warn', 'priority:low': 'neutral' }
  return m[label] ?? 'neutral'
}

export const StatusBadge = ({ status }: { status: string }) => {
  const map: Record<string, { label: string; tone: PillTone }> = {
    queued:    { label: 'Queued',          tone: 'neutral' },
    dev:       { label: 'In Development',  tone: 'accent'  },
    review:    { label: 'In Review',       tone: 'purple'  },
    'in-review':{ label: 'In Review',      tone: 'purple'  },
    fixing:    { label: 'Fixing',          tone: 'warn'    },
    blocked:   { label: 'Blocked',         tone: 'danger'  },
    merged:    { label: 'Merged',          tone: 'success' },
  }
  const s = map[status] ?? { label: status, tone: 'neutral' as PillTone }
  return <Pill tone={s.tone}>{s.label}</Pill>
}

// ── WindowChrome ──────────────────────────────────────────────────
export const WindowChrome = ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) => {
  const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)

  const handleControl = (action: 'close' | 'minimize' | 'maximize') => {
    window.potts?.windowControl(action)
  }

  return (
    <div className="window">
      <div className="window-titlebar" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
        {!isMac && (
          <div className="window-traffic" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <span className="dot dot-r" onClick={() => handleControl('close')} style={{ cursor: 'pointer' }} />
            <span className="dot dot-y" onClick={() => handleControl('minimize')} style={{ cursor: 'pointer' }} />
            <span className="dot dot-g" onClick={() => handleControl('maximize')} style={{ cursor: 'pointer' }} />
          </div>
        )}
        {isMac && <div className="window-spacer" style={{ width: 70 }} />}
        <div className="window-title">{title}</div>
        <div className="window-spacer" style={{ width: isMac ? 0 : 56 }} />
      </div>
      <div className="window-body">{children}</div>
    </div>
  )
}

// ── Sidebar ───────────────────────────────────────────────────────
import type { ProjectInfo } from '../../electron/ipc/ipc-types'

export const Sidebar = ({ view, setView, projects, activeProjectId, setActiveProjectId, runState, onToggleRun, sidebarLayout, itemCounts }: {
  view: string
  setView: (v: string) => void
  projects: ProjectInfo[]
  activeProjectId: string
  setActiveProjectId: (id: string) => void
  runState: { running: boolean; speed: number; toggling: boolean }
  onToggleRun: () => void
  sidebarLayout: string
  itemCounts?: Partial<Record<'issues' | 'review' | 'skills' | 'agents', number>>
}) => {
  const items = [
    { id: 'projects',  label: 'Projects',  icon: 'agents',    count: projects.length },
    { id: 'pipeline',  label: 'Pipeline',  icon: 'pipeline' },
    { id: 'brainstorm', label: 'Brainstorm', icon: 'sparkle' },
    { id: 'activity',  label: 'Activity',  icon: 'activity' },
    { id: 'issues',    label: 'Issues',    icon: 'issue',      count: itemCounts?.issues },
    { id: 'review',    label: 'PR Review', icon: 'pr',         count: itemCounts?.review },
    { id: 'skills',    label: 'Skills',    icon: 'sparkle',    count: itemCounts?.skills },
    { id: 'agents',    label: 'Agents',    icon: 'agents',     count: itemCounts?.agents },
    { id: 'settings',  label: 'Settings',  icon: 'settings' },
  ]
  const compact = sidebarLayout === 'compact'
  return (
    <aside className={`sidebar ${compact ? 'sidebar-compact' : ''}`}>
      <ProjectSwitcher projects={projects} activeProjectId={activeProjectId} onChange={setActiveProjectId} compact={compact} />
      <div className="sidebar-section">
        {!compact && <div className="sidebar-label">Workspace</div>}
        {items.map((it) => (
          <button key={it.id} className={`sidebar-item ${view === it.id ? 'active' : ''}`} onClick={() => setView(it.id)} title={compact ? it.label : undefined}>
            <Icon name={it.icon} />
            {!compact && <span className="sidebar-item-label">{it.label}</span>}
            {!compact && it.count != null && <span className="sidebar-count">{it.count}</span>}
          </button>
        ))}
      </div>
      <div className="sidebar-bottom">
        <button className={`run-btn ${runState.running ? 'running' : ''}`} onClick={onToggleRun} disabled={runState.toggling}>
          <Icon name={runState.running ? 'square' : 'play'} />
          {!compact && <span>{runState.toggling ? (runState.running ? 'Stopping…' : 'Starting…') : (runState.running ? 'Stop workflow' : 'Run workflow')}</span>}
        </button>
        {!compact && (
          <div className="run-status">
            <span className={`pulse ${runState.running ? 'on' : ''}`} />
            <span>{runState.toggling ? 'Switching…' : (runState.running ? `Live · ${runState.speed}× speed` : 'Idle')}</span>
          </div>
        )}
      </div>
    </aside>
  )
}

export const ProjectSwitcher = ({ projects, activeProjectId, onChange, compact }: {
  projects: ProjectInfo[]
  activeProjectId: string
  onChange: (id: string) => void
  compact: boolean
}) => {
  const [open, setOpen] = React.useState(false)
  const active = projects.find((p) => p.id === activeProjectId) || projects[0]
  if (!active) return null
  return (
    <div className="project-switcher">
      <button className="project-switcher-btn" onClick={() => setOpen((o) => !o)}>
        <div className="project-emblem" style={{ background: active.color }}>{active.glyph}</div>
        {!compact && (
          <>
            <div className="project-meta">
              <div className="project-name">{active.name}</div>
              <div className="project-org">{active.org}</div>
            </div>
            <Icon name="chevronDown" size={12} className="project-switcher-chev" />
          </>
        )}
      </button>
      {open && (
        <>
          <div className="popover-backdrop" onClick={() => setOpen(false)} />
          <div className="project-switcher-menu">
            <div className="project-switcher-menu-label">Switch project</div>
            {projects.map((p) => (
              <button key={p.id} className={`project-switcher-item ${p.id === activeProjectId ? 'active' : ''}`} onClick={() => { onChange(p.id); setOpen(false) }}>
                <div className="project-emblem" style={{ background: p.color, width: 22, height: 22 }}>{p.glyph}</div>
                <div className="project-switcher-item-titles">
                  <div className="project-switcher-item-name">{p.name}</div>
                  <div className="project-switcher-item-org">{p.repo}</div>
                </div>
                {p.id === activeProjectId && <Icon name="check" size={13} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ── Topbar ────────────────────────────────────────────────────────
export const Topbar = ({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) => (
  <header className="topbar">
    <div className="topbar-titles">
      <h1>{title}</h1>
      {subtitle && <p className="topbar-subtitle">{subtitle}</p>}
    </div>
    <div className="topbar-actions">{actions}</div>
  </header>
)

// ── Empty ─────────────────────────────────────────────────────────
export const Empty = ({ title, body }: { title: string; body?: string }) => (
  <div className="empty">
    <div className="empty-glyph" />
    <div className="empty-title">{title}</div>
    {body && <div className="empty-body">{body}</div>}
  </div>
)
