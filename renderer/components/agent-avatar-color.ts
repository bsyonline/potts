export function getAgentAvatarColor(seed: string | null | undefined): string {
  const normalized = (seed ?? '').trim().toLowerCase() || 'agent'

  // FNV-1a hash keeps color assignment deterministic across sessions.
  let hash = 2166136261
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  const hue = ((hash >>> 0) % 360 + 360) % 360
  return `oklch(62% 0.15 ${hue})`
}
