// What the "Seen any of these?" grid lists: film and TV titles on the
// household's platforms, taking turns between their languages (most votes
// first within each), topped up with the catalogue's `popular` titles. What's
// already marked seen doesn't change the list, so nothing moves or vanishes
// when tapped.
import { ALL_LANGUAGES } from './store.js'

export const SEEN_LIMIT = 40

const byVotes = (a, b) => (b.votes ?? 0) - (a.votes ?? 0)

// `main`: the turn-taking part; `more`: the top-up, shown under its own heading.
export function seenGrid(items, { platforms, languages }) {
  const mine = new Set(platforms)
  const listed = items.filter((i) => i.kind !== 'youtube' && i.providers.some((p) => mine.has(p)))
  const taken = new Set()
  const room = () => taken.size < SEEN_LIMIT
  const take = (list, item) => {
    if (!item || !room() || taken.has(item.id)) return
    taken.add(item.id)
    list.push(item)
  }

  const queues = ALL_LANGUAGES.filter((l) => languages.includes(l.id)).map((l) =>
    listed.filter((i) => i.lang === l.id).sort(byVotes),
  )
  const main = []
  for (let turn = 0; room() && queues.some((q) => turn < q.length); turn++) {
    for (const q of queues) take(main, q[turn])
  }

  const more = []
  for (const item of listed.filter((i) => i.popular).sort(byVotes)) take(more, item)
  return { main, more }
}

// The line under the screen's title, naming only languages the grid really has.
export function seenLine({ main, more }, languages, marked) {
  const present = new Set([...main, ...more].map((i) => i.lang))
  const names = ALL_LANGUAGES.filter((l) => languages.includes(l.id) && present.has(l.id)).map((l) => l.label)
  const last = names.pop()
  const where = !last ? 'Popular titles' : `Popular in ${names.length ? `${names.join(', ')} and ${last}` : last}`
  return `${where}. ${marked} marked.`
}
