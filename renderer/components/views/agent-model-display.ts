export function formatAgentModelDisplay(model: string | null | undefined): string {
  if (!model) return '—'

  return model.replace(/-(\d+)-(\d+)$/, '-$1.$2')
}
