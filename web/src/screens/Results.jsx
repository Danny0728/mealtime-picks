import { useState } from 'react'
import { LEVELS, MOODS, TIMES, levelFor, moodsOf } from '../lib/picker.js'
import { ALL_PLATFORMS, SEEN_RATINGS } from '../lib/store.js'
import { Back, Badge, Bookmark, External, IconButton, OpenLink, Poster, Shuffle, spotlightMove } from '../components/ui.jsx'
import { About, DetailBadges } from '../components/Details.jsx'
import { VaultButton } from './Vault.jsx'
import { copyTitleFor } from '../lib/toast.js'

const label = (list, id) => list.find((x) => x.id === id)?.label
export const platformName = (id) => ALL_PLATFORMS.find((p) => p.id === id)?.label ?? id

// Where the "Open" button goes. Platform search pages are the most reliable
// deep link we have; TMDB's watch page (JustWatch data) is the fallback.
export function openUrl(item, platform) {
  const q = encodeURIComponent(item.name)
  switch (platform) {
    case 'youtube':
      return item.link || `https://www.youtube.com/results?search_query=${q}`
    case 'netflix':
      return `https://www.netflix.com/search?q=${q}`
    case 'prime':
      return `https://www.primevideo.com/search/?phrase=${q}`
    default:
      return item.link || `https://www.themoviedb.org/search?query=${q}`
  }
}

export default function Results({ store, go, results, vault, onPicked, onSeen, onLater, onShuffle }) {
  const { ask, picks } = results
  const [rating, setRating] = useState(null) // key of the pick asking "How was it?"
  const moods = moodsOf(ask).map((m) => label(MOODS, m)).filter(Boolean).join(' or ')
  // With "Family-safe only" on, the picks are Sweet whatever was chosen.
  const level = LEVELS.find((l) => l.id === levelFor(store.settings, ask.who))
  const summary = [label(TIMES, ask.time), moods, `${level.label} ${level.emoji}`].filter(Boolean).join(' · ')
  const mine = new Set(store.settings.platforms)

  return (
    <main className="flex min-h-full flex-1 flex-col gap-4 px-5 pt-6 pb-7 lg:px-10 lg:pt-10">
      <header className="flex items-center gap-3">
        <IconButton label="Back" onClick={() => go('pick')}><Back /></IconButton>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[34px] leading-none tracking-[0.02em]">
            {picks.length ? `Here ${picks.length === 1 ? 'is 1' : `are ${picks.length}`}` : 'Nothing fits yet'}
          </h1>
          <p className="text-sm text-muted">{summary}</p>
        </div>
        {/* The same as the big button at the bottom, without scrolling down to it. */}
        <button
          type="button"
          aria-label="What else is cooking? Show me others"
          onClick={onShuffle}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink shadow-lg transition-opacity hover:opacity-90"
        >
          <Shuffle size={22} />
        </button>
      </header>

      {picks.length > 0 && results.moodMatched === false && (
        <p className="rounded-2xl bg-chip px-4 py-3 text-sm text-soft">
          Not much for that mood on your platforms this week, so these are the best of the rest.
        </p>
      )}

      {!picks.length && (
        <p className="rounded-2xl border border-hair bg-card p-4 text-[15px] text-soft">
          Nothing matches all of that. Try more time, another mood, or add a platform in setup.
        </p>
      )}

      {/* Phones: one column. Laptops: three side by side to compare. */}
      <div className="contents lg:grid lg:grid-cols-3 lg:gap-5">
      {picks.map((p) => {
        const main = p.items[0]
        const platform = main.providers.find((x) => mine.has(x)) ?? main.providers[0]
        const title = p.kind === 'combo' ? p.items.map((i) => i.name).join(' + ') : main.name
        const when =
          p.kind === 'continue'
            ? p.episodes > 1 ? `Episodes ${p.epFrom}–${p.epFrom + p.episodes - 1}` : `Episode ${p.epFrom}`
            : p.episodes
              ? `Episode${p.episodes > 1 ? `s 1–${p.episodes}` : ' 1'}`
              : null
        return (
          <article key={p.key} onMouseMove={spotlightMove} className="spotlight relative isolate flex flex-col gap-3 overflow-hidden rounded-[22px] border border-hair bg-card p-3.5">
            {/* Lit by its own poster: a blurred copy behind, a veil so text stays readable. */}
            {main.poster && p.kind !== 'combo' && (
              <>
                <div aria-hidden="true" className="card-glow absolute -inset-5 -z-10 bg-cover bg-center" style={{ backgroundImage: `url(${main.poster})` }} />
                <div aria-hidden="true" className="card-veil absolute inset-0 -z-10" />
              </>
            )}
            <div className="flex gap-3 lg:flex-col">
              <Poster item={main} count={p.items.length} size="card" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <Badge>{platformName(platform)}</Badge>
                  {p.minutes ? <Badge>{p.kind === 'combo' ? `~${p.minutes} min total` : `${p.minutes} min`}</Badge> : null}
                  {when && <Badge>{when}</Badge>}
                </div>
                <h2 className="text-[19px] leading-tight font-bold">
                  {title}
                  {main.year && p.kind !== 'combo' ? <span className="font-normal text-soft"> ({main.year})</span> : null}
                </h2>
                {p.kind !== 'combo' && <DetailBadges item={main} languages={store.settings.languages} />}
              </div>
            </div>
            {p.kind !== 'combo' && <About item={main} />}
            {/* From here down sits at the bottom, so the three cards line up. */}
            <p className="mt-auto text-[13px] leading-snug font-medium text-gold">★ {p.reason}</p>
            {rating === p.key ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold">How was it?</p>
                <div className="grid grid-cols-3 gap-2">
                  {SEEN_RATINGS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => { setRating(null); onSeen(p, r.id) }}
                      className="min-h-11 rounded-xl border border-line bg-card/50 px-1 text-sm backdrop-blur-md font-semibold transition-colors hover:border-gold"
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => { setRating(null); onSeen(p, null) }} className="min-h-9 text-sm text-muted transition-colors hover:text-ink">
                  Skip
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                <OpenLink
                  href={openUrl(main, platform)}
                  onClick={() => {
                    onPicked(p)
                    if (platform !== 'youtube') copyTitleFor(main.name, platformName(platform))
                  }}
                  className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-2 text-sm font-semibold text-primary-ink transition-opacity hover:opacity-90"
                >
                  {p.kind === 'combo' ? 'Play first' : `Open ${platformName(platform)}`} <External />
                </OpenLink>
                <button
                  type="button"
                  onClick={() => setRating(p.key)}
                  className="min-h-11 rounded-xl border border-line bg-card/50 px-3 text-sm backdrop-blur-md font-semibold transition-colors hover:border-gold"
                >
                  Seen it
                </button>
                <button
                  type="button"
                  onClick={() => onLater(p)}
                  className="flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card/50 px-3 text-sm backdrop-blur-md font-semibold transition-colors hover:border-gold"
                >
                  <Bookmark /> Later
                </button>
              </div>
            )}
            {/* Owner only: add this pick to (or take it out of) the Vault. */}
            {p.kind !== 'combo' && <VaultButton vault={vault} item={main} />}
          </article>
        )
      })}
      </div>

      <div className="flex-1" />

      <button
        type="button"
        onClick={onShuffle}
        className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-gold bg-card text-base font-semibold text-gold transition-colors hover:bg-chip lg:mx-auto lg:w-[360px]"
      >
        <span className="flex flex-col items-center leading-tight">
          <span className="flex items-center gap-2"><span aria-hidden="true">🍳</span> What else is cooking?</span>
          <span className="text-xs font-medium opacity-75">show me others</span>
        </span>
      </button>
      <p className="text-center text-xs text-muted">Title data and images from TMDB</p>
    </main>
  )
}
