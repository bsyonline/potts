import { describe, expect, it } from 'vitest'
import { CUSTOM_MODEL_VALUE, getCustomModelInputValue, getModelSelectValue } from '../renderer/components/views/agent-model-selection.js'

describe('agent model selection helpers', () => {
  it('uses the preset value when the current model is in the preset list', () => {
    const presets = ['claude-opus-4-7', 'claude-sonnet-4-6']

    expect(getModelSelectValue('claude-sonnet-4-6', presets)).toBe('claude-sonnet-4-6')
    expect(getCustomModelInputValue('claude-sonnet-4-6', presets)).toBe('')
  })

  it('switches to the custom option when the current model is not in the preset list', () => {
    const presets = ['gpt-4o', 'o3']

    expect(getModelSelectValue('gpt-5.1', presets)).toBe(CUSTOM_MODEL_VALUE)
    expect(getCustomModelInputValue('gpt-5.1', presets)).toBe('gpt-5.1')
  })

  it('falls back to the custom option when there are no presets', () => {
    expect(getModelSelectValue('', [])).toBe(CUSTOM_MODEL_VALUE)
    expect(getCustomModelInputValue('', [])).toBe('')
  })
})