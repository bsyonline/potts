import { describe, expect, it } from 'vitest'
import { formatAgentModelDisplay } from '../renderer/components/views/agent-model-display.js'

describe('formatAgentModelDisplay', () => {
  it('formats Claude model patch versions with a dot', () => {
    expect(formatAgentModelDisplay('claude-sonnet-4-6')).toBe('claude-sonnet-4.6')
    expect(formatAgentModelDisplay('claude-opus-4-7')).toBe('claude-opus-4.7')
  })

  it('leaves other model names unchanged', () => {
    expect(formatAgentModelDisplay('gpt-4o')).toBe('gpt-4o')
    expect(formatAgentModelDisplay('gemini-2.5-pro')).toBe('gemini-2.5-pro')
  })

  it('renders an em dash-equivalent placeholder for missing models', () => {
    expect(formatAgentModelDisplay(null)).toBe('—')
    expect(formatAgentModelDisplay('')).toBe('—')
  })
})
