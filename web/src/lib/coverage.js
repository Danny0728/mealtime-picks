// How many titles each language really has for this household, so Setup can be
// honest about the thin ones (ADR 0003).

export const LOW_COVERAGE = 40

// Film and TV titles per language on the chosen platforms, or on all of them
// when none are chosen. YouTube videos don't count.
export function coverage(items, platforms) {
  const mine = new Set(platforms)
  const counts = {}
  for (const it of items) {
    if (it.kind === 'youtube') continue
    if (mine.size && !it.providers.some((p) => mine.has(p))) continue
    counts[it.lang] = (counts[it.lang] ?? 0) + 1
  }
  return counts
}

export const isLow = (counts, lang) => (counts[lang] ?? 0) < LOW_COVERAGE

export function coverageNote(n, language) {
  if (!n) return `No ${language} titles on your platforms yet.`
  return `Only ${n} ${language} ${n === 1 ? 'title' : 'titles'} on your platforms so far. We add more as we find them.`
}
