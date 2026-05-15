import { describe, expect, it } from 'vitest'
import { getAgentAvatarColor } from '../renderer/components/agent-avatar-color.js'

describe('getAgentAvatarColor', () => {
  it('returns the same color for the same seed', () => {
    const a = getAgentAvatarColor('Hopper')
    const b = getAgentAvatarColor('Hopper')
    expect(a).toBe(b)
  })

  it('returns different colors for different seeds', () => {
    const hopper = getAgentAvatarColor('Hopper')
    const lovelace = getAgentAvatarColor('Lovelace')
    expect(hopper).not.toBe(lovelace)
  })

  it('falls back to a deterministic default for empty seed', () => {
    expect(getAgentAvatarColor('')).toMatch(/^oklch\(/)
  })
})
