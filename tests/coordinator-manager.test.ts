import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentStore } from '../src/storage/agent-store.js'
import { ensurePipelineStageSkills } from '../src/coordinator-manager.js'

const TMP_DIRS: string[] = []

function mkTempWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'potts-skill-wire-'))
  TMP_DIRS.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of TMP_DIRS.splice(0)) {
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  }
})

describe('ensurePipelineStageSkills', () => {
  it('wires developer/reviewer stage defaults to pipeline skills', () => {
    const root = mkTempWorkspace()
    const skillsDir = join(root, 'potts-skills')
    const devSkill = join(skillsDir, 'test-driven-development-pipeline', 'SKILL.md')
    const finishSkill = join(skillsDir, 'finishing-a-development-branch-pipeline', 'SKILL.md')
    const reviewSkill = join(skillsDir, 'requesting-code-review-pipeline', 'SKILL.md')
    const fixSkill = join(skillsDir, 'receiving-code-review-pipeline', 'SKILL.md')
    const debugSkill = join(skillsDir, 'systematic-debugging-pipeline', 'SKILL.md')
    const brainstormSkill = join(skillsDir, 'brainstorming-pipeline', 'SKILL.md')
    const planSkill = join(skillsDir, 'writing-plans-pipeline', 'SKILL.md')

    mkdirSync(join(skillsDir, 'test-driven-development-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'finishing-a-development-branch-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'requesting-code-review-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'receiving-code-review-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'systematic-debugging-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'brainstorming-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'writing-plans-pipeline'), { recursive: true })

    writeFileSync(devSkill, '# dev skill\n')
    writeFileSync(finishSkill, '# finish skill\n')
    writeFileSync(reviewSkill, '# review skill\n')
    writeFileSync(fixSkill, '# fix skill\n')
    writeFileSync(debugSkill, '# debug skill\n')
    writeFileSync(brainstormSkill, '# brainstorm skill\n')
    writeFileSync(planSkill, '# plan skill\n')

    const store = new AgentStore(join(root, 'data', 'agents.sqlite'))
    const dev = store.createAgent({
      name: 'dev-agent',
      role: 'developer',
      prompt: null,
      backend: 'codex',
      model: null,
      skills: [],
    })
    const reviewer = store.createAgent({
      name: 'review-agent',
      role: 'reviewer',
      prompt: null,
      backend: 'claude',
      model: null,
      skills: [],
    })
    const brainstormer = store.createAgent({
      name: 'brainstorm-agent',
      role: 'brainstormer',
      prompt: null,
      backend: 'codex',
      model: null,
      skills: [],
    })
    const planner = store.createAgent({
      name: 'plan-agent',
      role: 'planner',
      prompt: null,
      backend: 'codex',
      model: null,
      skills: [],
    })

    ensurePipelineStageSkills(store, skillsDir)

    const devAfter = store.getAgent(dev.id)
    const reviewAfter = store.getAgent(reviewer.id)
    const brainstormAfter = store.getAgent(brainstormer.id)
    const planAfter = store.getAgent(planner.id)

    expect(devAfter?.skills).toContain(devSkill)
    expect(devAfter?.skills).toContain(finishSkill)
    expect(devAfter?.skills).toContain(fixSkill)
    expect(devAfter?.skills).toContain(debugSkill)
    expect(reviewAfter?.skills).toContain(reviewSkill)
    expect(brainstormAfter?.skills).toContain(brainstormSkill)
    expect(planAfter?.skills).toContain(planSkill)

    expect(store.getAgentStageDefaultSkill(dev.id, 'dev')).toBe(devSkill)
    expect(store.getAgentStageDefaultSkill(dev.id, 'fix')).toBe(fixSkill)
    expect(store.getAgentStageDefaultSkill(reviewer.id, 'review')).toBe(reviewSkill)
    expect(store.getAgentStageDefaultSkill(brainstormer.id, 'brainstorm')).toBe(brainstormSkill)
    expect(store.getAgentStageDefaultSkill(planner.id, 'plan')).toBe(planSkill)
  })

  it('does not override an existing readable stage default', () => {
    const root = mkTempWorkspace()
    const skillsDir = join(root, 'potts-skills')
    const devSkill = join(skillsDir, 'test-driven-development-pipeline', 'SKILL.md')
    const customSkill = join(skillsDir, 'custom-dev', 'SKILL.md')

    mkdirSync(join(skillsDir, 'test-driven-development-pipeline'), { recursive: true })
    mkdirSync(join(skillsDir, 'custom-dev'), { recursive: true })

    writeFileSync(devSkill, '# dev skill\n')
    writeFileSync(customSkill, '# custom dev skill\n')

    const store = new AgentStore(join(root, 'data', 'agents.sqlite'))
    const dev = store.createAgent({
      name: 'dev-agent-custom',
      role: 'developer',
      prompt: null,
      backend: 'codex',
      model: null,
      skills: [customSkill],
    })
    store.setAgentStageDefaultSkill(dev.id, 'dev', customSkill)

    ensurePipelineStageSkills(store, skillsDir)

    expect(store.getAgentStageDefaultSkill(dev.id, 'dev')).toBe(customSkill)
    expect(store.getAgent(dev.id)?.skills).toContain(customSkill)
    expect(store.getAgent(dev.id)?.skills).toContain(devSkill)
  })
})
