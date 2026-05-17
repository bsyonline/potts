import React from 'react'

// Lightweight markdown renderer. Supports: headings, bold/italic, inline code,
// fenced code blocks, ordered and unordered lists, links, and paragraphs.
// No external dependencies; safe-by-default (text content escaped by React).

export function Markdown({ source, emptyText, className }: {
  source?: string | null
  emptyText?: string
  className?: string
}) {
  const raw = typeof source === 'string' ? source : (source == null ? '' : String(source))
  const text = raw.trim()
  if (!text) return <span className="muted-text">{emptyText ?? ''}</span>
  return <div className={`md ${className ?? ''}`}>{renderMarkdown(text)}</div>
}

function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split(/\r?\n/)
  const nodes: React.ReactNode[] = []
  let i = 0
  let key = 0
  const nextKey = () => `md-${key++}`

  while (i < lines.length) {
    const line = lines[i]

    // fenced code block
    const fence = line.match(/^\s*```(\w*)\s*$/)
    if (fence) {
      const lang = fence[1] || ''
      i += 1
      const code: string[] = []
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        code.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      nodes.push(
        <pre key={nextKey()} className={lang ? `language-${lang}` : undefined}>
          <code>{code.join('\n')}</code>
        </pre>
      )
      continue
    }

    // heading
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const Tag = (`h${level}` as unknown) as keyof JSX.IntrinsicElements
      nodes.push(<Tag key={nextKey()}>{renderInline(heading[2], nextKey)}</Tag>)
      i += 1
      continue
    }

    // horizontal rule
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      nodes.push(<hr key={nextKey()} />)
      i += 1
      continue
    }

    // ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i += 1
      }
      nodes.push(
        <ol key={nextKey()}>
          {items.map((item) => <li key={nextKey()}>{renderInline(item, nextKey)}</li>)}
        </ol>
      )
      continue
    }

    // unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''))
        i += 1
      }
      nodes.push(
        <ul key={nextKey()}>
          {items.map((item) => <li key={nextKey()}>{renderInline(item, nextKey)}</li>)}
        </ul>
      )
      continue
    }

    // blank line
    if (!line.trim()) {
      i += 1
      continue
    }

    // paragraph: gather following non-block lines
    const paragraph: string[] = [line]
    i += 1
    while (
      i < lines.length
      && lines[i].trim()
      && !/^\s*```/.test(lines[i])
      && !/^\s*#{1,6}\s+/.test(lines[i])
      && !/^\s*[-*+]\s+/.test(lines[i])
      && !/^\s*\d+\.\s+/.test(lines[i])
      && !/^\s*(---+|\*\*\*+|___+)\s*$/.test(lines[i])
    ) {
      paragraph.push(lines[i])
      i += 1
    }
    nodes.push(<p key={nextKey()}>{renderInline(paragraph.join(' '), nextKey)}</p>)
  }
  return nodes
}

// Inline: **bold**, *italic*, `code`, [text](url)
function renderInline(text: string, nextKey: () => string): React.ReactNode[] {
  const tokens: React.ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let m: RegExpExecArray | null = re.exec(text)
  while (m) {
    if (m.index > last) tokens.push(text.slice(last, m.index))
    if (m[1] ?? m[2]) tokens.push(<strong key={nextKey()}>{m[1] ?? m[2]}</strong>)
    else if (m[3] ?? m[4]) tokens.push(<em key={nextKey()}>{m[3] ?? m[4]}</em>)
    else if (m[5]) tokens.push(<code key={nextKey()}>{m[5]}</code>)
    else if (m[6] && m[7]) tokens.push(<a key={nextKey()} href={m[7]} target="_blank" rel="noreferrer">{m[6]}</a>)
    last = m.index + m[0].length
    m = re.exec(text)
  }
  if (last < text.length) tokens.push(text.slice(last))
  return tokens
}
