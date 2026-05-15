interface SkillInfoLike {
  path: string
  name: string
}

export function getSkillDisplayName(skillPath: string, skills: SkillInfoLike[]): string {
  const match = skills.find((skill) => skill.path === skillPath)
  if (match) return match.name

  const parts = skillPath.split('/').filter(Boolean)
  const last = parts.at(-1) ?? skillPath
  return last === 'SKILL.md' ? (parts.at(-2) ?? last) : last.replace(/\.md$/i, '')
}
