export const CUSTOM_MODEL_VALUE = '__custom_model__'

export function getModelSelectValue(model: string | null | undefined, presets: string[]): string {
  if (model && presets.includes(model)) return model
  return CUSTOM_MODEL_VALUE
}

export function getCustomModelInputValue(model: string | null | undefined, presets: string[]): string {
  if (!model || presets.includes(model)) return ''
  return model
}
