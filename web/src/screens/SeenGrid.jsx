import { SEEN_RATINGS } from '../lib/store.js'
import { seenGrid, seenLine } from '../lib/seengrid.js'
import { Back, IconButton } from '../components/ui.jsx'

const GRID = 'grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 lg:grid-cols-6 lg:gap-4'
const ACTION = 'min-h-11 rounded-xl border border-gold bg-card px-4 text-sm font-semibold text-gold hover:bg-chip'

// The obvious titles everyone has seen: one tap each removes them for good,
// and an optional "how was it?" teaches the picker the family's taste.
export default function SeenGrid({ store, update, go, catalog }) {
  const { platforms, languages } = store.settings
  const ready = catalog.status === 'ready'
  const grid = ready ? seenGrid(catalog.data.items, store.settings) : { main: [], more: [] }
  const listed = grid.main.length + grid.more.length > 0
  const seen = new Set(store.seen)
  const toggle = (id) =>
    update((s) => {
      if (s.seen.includes(id)) {
        s.seen = s.seen.filter((x) => x !== id)
        delete s.seenRatings[id]
      } else {
        s.seen = [...s.seen, id]
      }
      return s
    })
  const rate = (id, value) =>
    update((s) => {
      if (s.seenRatings[id] === value) delete s.seenRatings[id]
      else s.seenRatings[id] = value
      return s
    })

  const card = (it) => {
    const on = seen.has(it.id)
    const rating = store.seenRatings[it.id]
    return (
      <li key={it.id} className="flex flex-col gap-1 [content-visibility:auto] [contain-intrinsic-size:290px]">
        <button
          type="button"
          aria-pressed={on}
          onClick={() => toggle(it.id)}
          className={`relative flex flex-1 scroll-mb-20 flex-col gap-1.5 rounded-xl border p-1.5 text-left transition-colors ${on ? 'border-sel bg-sel text-sel-ink' : 'border-hair bg-card hover:border-gold'}`}
        >
          {it.poster ? (
            <img src={it.poster} alt="" loading="lazy" className={`aspect-[2/3] w-full rounded-lg object-cover ${on ? 'opacity-50' : ''}`} />
          ) : (
            <div className="aspect-[2/3] w-full rounded-lg bg-chip" />
          )}
          {on && <span aria-hidden="true" className="absolute top-3 left-3 rounded-md bg-sel px-2 py-0.5 text-xs font-semibold text-sel-ink">✓ Seen</span>}
          <span className="line-clamp-2 text-[13px] leading-tight font-medium">{it.name}</span>
        </button>
        {on && (
          <div role="group" aria-label={`How was ${it.name}?`} className="grid grid-cols-3 gap-1">
            {SEEN_RATINGS.map((r) => (
              <button
                key={r.id}
                type="button"
                // The name has to contain the visible word.
                aria-label={r.id === 'disliked' ? "Nah, didn't like it" : r.label}
                aria-pressed={rating === r.id}
                onClick={() => rate(it.id, r.id)}
                className={`min-h-11 rounded-lg border text-[13px] font-semibold transition-colors ${rating === r.id ? 'border-sel bg-sel text-sel-ink' : 'border-line bg-card hover:border-gold'}`}
              >
                {r.short}
              </button>
            ))}
          </div>
        )}
      </li>
    )
  }

  // Why there's nothing to tick off.
  const why = !platforms.length
    ? "Choose what you have in Setup and we'll list popular titles to tick off."
    : platforms.every((p) => p === 'youtube')
      ? "YouTube videos aren't listed here. Add another platform in Setup to tick off films and shows."
      : null

  return (
    <main className="flex flex-1 flex-col gap-4 px-5 pt-6 pb-7 lg:px-10 lg:pt-10">
      <header className="flex items-center gap-3">
        <IconButton label="Back" onClick={() => go('setup')}><Back /></IconButton>
        <div>
          <h1 className="font-display text-[34px] leading-none tracking-[0.02em]">Seen any of these?</h1>
          {listed && <p className="text-sm text-muted">{seenLine(grid, languages, store.seen.length)}</p>}
        </div>
      </header>
      {catalog.status === 'loading' && <p className="text-[15px] text-soft">Loading titles…</p>}
      {catalog.status === 'error' && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-[15px] text-soft">Couldn't load this week's list. Check your connection.</p>
          <button type="button" onClick={() => window.location.reload()} className={ACTION}>Try again</button>
        </div>
      )}
      {ready && !listed && (
        <div className="flex flex-col gap-3 rounded-2xl border border-hair bg-card p-4 text-[15px] text-soft">
          <p>{why ?? 'Nothing to tick off for your platforms yet. Check back after the next weekly update.'}</p>
          {why && <button type="button" onClick={() => go('setup')} className={ACTION}>Choose platforms</button>}
        </div>
      )}
      {listed && <p className="text-[13px] text-soft">Tap what you've seen, then say how it was. We'll stop suggesting it and learn your taste.</p>}
      {grid.main.length > 0 && <ul className={GRID}>{grid.main.map(card)}</ul>}
      {grid.main.length > 0 && grid.more.length > 0 && (
        <h2 className="pt-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">More popular titles</h2>
      )}
      {grid.more.length > 0 && <ul className={GRID}>{grid.more.map(card)}</ul>}
      <button type="button" onClick={() => go('setup')} className="safe-b-4 sticky mt-auto min-h-[52px] rounded-2xl bg-primary text-base font-semibold text-primary-ink transition-opacity hover:opacity-90 lg:mx-auto lg:w-[360px]">
        Done
      </button>
    </main>
  )
}
