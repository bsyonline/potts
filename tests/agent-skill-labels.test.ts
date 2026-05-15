import { describe, expect, it } from 'vitest'
import { getSkillDisplayName } from '../renderer/components/views/agent-skill-labels.js'

describe('getSkillDisplayName', () => {
  it('prefers the loaded skill name over the raw path segment', () => {
    const label = getSkillDisplayName(
      '/Users/rolex/.copilot/skills/systematic-debugging/SKILL.md',
      [{
        path: '/Users/rolex/.copilot/skills/systematic-debugging/SKILL.md',
        name: 'Systematic Debugging',
        group: 'superpowers',
        source: 'project',
      }],
    )

    expect(label).toBe('Systematic Debugging')
  })

  it('falls back to the skill directory name for SKILL.md paths', () => {
    const label = getSkillDisplayName('/Users/rolex/.copilot/skills/test-driven-development/SKILL.md', [])

    expect(label).toBe('test-driven-development')
  })

  it('falls back to the markdown basename for flat skill files', () => {
    const label = getSkillDisplayName('/workspace/skills/custom-review.md', [])

    expect(label).toBe('custom-review')
  })
})
