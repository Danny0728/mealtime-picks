import { useEffect, useMemo, useRef, useState } from 'react'
import { LEVELS, MOODS, TIMES, levelFor } from '../lib/picker.js'
import { wallPosters } from '../lib/wall.js'
import { ctaState } from '../lib/cta.js'
import { shouldNudge } from '../lib/nudge.js'
import PosterWall from '../components/PosterWall.jsx'
import SignInNudge from '../components/SignInNudge.jsx'
import FamilySafeNote from '../components/FamilySafeNote.jsx'
import { answerFamilySafeNote } from '../lib/store.js'
import { Avatar } from './Setup.jsx'
import { Bookmark, Chip, Flame, Inbox, Lock, NavButton, Pause, SearchIcon, Section, Sliders, ThumbUp } from '../components/ui.jsx'

const DAY = 864e5
const PROJECTOR_MS = 700

export default function PickScreen({ store, update, go, catalog, byId, account, vault, onPick, onFeedback, nudgeDismissed, onDismissNudge }) {
  const [ask, setAsk] = useState(store.lastAsk)
  const [thanks, setThanks] = useState(null)
  const set = (k, v) => setAsk((a) => ({ ...a, [k]: v }))
  // Moods are a multi-select: several mean any of them.
  const toggleMood = (m) =>
    setAsk((a) => ({ ...a, moods: a.moods.includes(m) ? a.moods.filter((x) => x !== m) : [...a.moods, m] }))

  // The most recent pick nobody has rated yet (within a week).
  const pending = [...store.history]
    .reverse()
    .find((h) => h.status === 'picked' && !h.feedback && Date.now() - h.at < 7 * DAY)
  const pendingItem = pending && byId.get(pending.id)

  const rate = (value, label) => {
    onFeedback(pending.at, value)
    setThanks(label)
  }

  // The card that was just answered is gone, so focus goes to the thank-you.
  const thanksRef = useRef(null)
  useEffect(() => {
    if (thanks) thanksRef.current?.focus({ preventScroll: true })
  }, [thanks])

  // The old "Family-safe only: on" was switched off; ask until answered.
  const lockNote = Boolean(store.settings.familySafeWasOn)
  const spicyHeadingRef = useRef(null)
  const answerLockNote = (turnOn) => {
    update((st) => answerFamilySafeNote(st, turnOn))
    spicyHeadingRef.current?.focus({ preventScroll: true })
  }

  // The sign-in nudge: after a first like, one question at a time.
  const [triedSignIn, setTriedSignIn] = useState(false)
  const signedInHere = triedSignIn && Boolean(account.user)
  const nudging =
    !signedInHere &&
    shouldNudge({ store, account, dismissed: nudgeDismissed, asking: lockNote || Boolean(pendingItem && !thanks) })
  const signedInRef = useRef(null)
  useEffect(() => {
    if (signedInHere) signedInRef.current?.focus({ preventScroll: true })
  }, [signedInHere])
  const timeHeadingRef = useRef(null)
  const dismissNudge = () => {
    setTriedSignIn(false)
    onDismissNudge()
    timeHeadingRef.current?.focus({ preventScroll: true })
  }

  // "Show me picks": the projector switches on (a lamp glows, a beam sweeps up
  // the screen), then the picks are shown.
  const [projecting, setProjecting] = useState(false)
  const showPicks = () => {
    if (projecting) return // already on the way
    const serve = () => {
      if (nudging) onDismissNudge()
      onPick(ask)
    }
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return serve()
    setProjecting(true)
    setTimeout(serve, PROJECTOR_MS)
  }

  // "Family-safe only" shows Sweet without touching the saved level.
  const locked = store.settings.familySafe
  const level = levelFor(store.settings, ask.who)

  const ready = catalog.status === 'ready'
  const posters = useMemo(
    () => wallPosters(ready ? catalog.data.items : [], store),
    [ready, catalog, store],
  )
  const platformCount = store.settings.platforms.length
  const cta = ctaState(catalog.status, platformCount)
  const platformsLabel = platformCount
    ? `From ${platformCount} platform${platformCount > 1 ? 's' : ''} you have`
    : 'Choose your platforms in Setup first'

  return (
    <main className="relative isolate flex min-h-full flex-1 flex-col gap-[22px] overflow-hidden px-5 pt-6 pb-7 lg:grid lg:min-h-screen lg:grid-cols-[1fr_400px] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:overflow-visible lg:px-14 lg:py-10">
      <div className="absolute inset-0 -z-10 lg:fixed"><PosterWall posters={posters} /></div>
      <header className="flex flex-col gap-3 lg:col-span-2 lg:flex-row lg:items-center lg:justify-between">
        <p className="self-start rounded-lg border border-hair bg-ground px-2.5 py-1 font-display text-base tracking-[0.14em] text-gold lg:self-center lg:text-xl">MEALTIME PICKS</p>
        <nav aria-label="Main" className="grid grid-cols-5 gap-1.5 lg:w-[400px] lg:gap-2">
          <NavButton label={`Watchlist (${store.watchlist.length})`} text="Watchlist" onClick={() => go('watchlist')}>
            <Bookmark size={20} />
            {store.watchlist.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-linear-to-b from-cta-from to-cta-to px-1 text-center text-[11px] leading-5 font-bold text-cta-ink">
                {store.watchlist.length}
              </span>
            )}
          </NavButton>
          <NavButton label="The Vault" text="Vault" onClick={() => go('vault')}><span className="text-gold"><Lock /></span></NavButton>
          <NavButton label="Popular" text="Popular" onClick={() => go('popular')}><Flame /></NavButton>
          <NavButton label="Saved from Instagram" text="Instagram" onClick={() => go('inbox')}><Inbox /></NavButton>
          <NavButton label="Setup" text="Setup" onClick={() => go('setup')}>
            {account.user ? <Avatar user={account.user} size={24} /> : <Sliders />}
          </NavButton>
        </nav>
      </header>

      <div className="hero-scrim mt-[90px] flex w-fit flex-col gap-1.5 self-start lg:col-start-1 lg:row-start-2 lg:mt-0 lg:mb-4 lg:self-end">
        <p className="self-start rounded-md bg-ground px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold lg:text-[13px]">Tonight's showing</p>
        <h1 className="font-display text-[52px] leading-[0.92] [text-shadow:0_4px_24px_var(--color-ground)] lg:text-[104px] lg:leading-[0.86]">
          What are we<br />watching?
        </h1>
      </div>

      {/* Phones: these flow in the page as before. Laptops: the right-hand column. */}
      <div className="contents lg:col-start-2 lg:row-start-2 lg:flex lg:flex-col lg:justify-center lg:gap-[22px]">

      {lockNote && (
        <FamilySafeNote onTurnOn={() => answerLockNote(true)} onKeepOff={() => answerLockNote(false)} />
      )}

      {pendingItem && !thanks && (
        <div className="flex flex-col gap-3 rounded-2xl border border-hair bg-card p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Last time</p>
            <p className="text-[17px] font-semibold">{pendingItem.name}</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <FeedbackButton onClick={() => rate('liked', 'liked it')}><ThumbUp /> Liked</FeedbackButton>
            <FeedbackButton onClick={() => rate('disliked', 'not for you')}><ThumbUp down /> Nah</FeedbackButton>
            <FeedbackButton onClick={() => rate('unfinished', "didn't finish")}><Pause /> Didn't finish</FeedbackButton>
          </div>
        </div>
      )}
      {thanks && (
        <p ref={thanksRef} tabIndex={-1} className="rounded-2xl bg-good-bg px-4 py-3.5 text-[15px] font-medium text-good">
          Noted: {thanks}. That helps the next picks.
        </p>
      )}

      {nudging && (
        <SignInNudge account={account} tried={triedSignIn} onTry={() => setTriedSignIn(true)} onDismiss={dismissNudge} />
      )}
      {signedInHere && (
        <p ref={signedInRef} tabIndex={-1} className="rounded-2xl bg-good-bg px-4 py-3.5 text-[15px] font-medium text-good">
          Signed in. Your ratings now follow you to your other devices.
        </p>
      )}

      {/* Search is the owner's tool for filling the Vault. */}
      {vault.admin && (
        <button type="button" onClick={() => go('search')}
          className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card/60 text-sm font-semibold backdrop-blur-md transition-colors hover:border-gold">
          <SearchIcon /> Search
        </button>
      )}

      <Section title="Time we have" headingRef={timeHeadingRef}>
        <div className="flex flex-wrap gap-2">
          {TIMES.map((t) => (
            <Chip key={t.id} on={ask.time === t.id} onClick={() => set('time', t.id)}>{t.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="What are you looking for?" hint="Pick any you're up for, or none for anything.">
        <div className="flex flex-wrap gap-2">
          {MOODS.map((m) => (
            <Chip key={m.id} on={ask.moods.includes(m.id)} onClick={() => toggleMood(m.id)}>{m.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="How spicy tonight?" headingRef={spicyHeadingRef}>
        <div className="grid grid-cols-2 gap-2">
          {LEVELS.map((l) => (
            <Chip key={l.id} on={level === l.id} disabled={locked && level !== l.id}
              onClick={locked ? undefined : () => set('who', l.id)} shape="rounded-2xl px-2">
              <span className="flex flex-col items-center gap-0.5 py-2 leading-tight">
                <span>{l.label} <span aria-hidden="true">{l.emoji}</span></span>
                <span className="text-[11px] font-normal text-balance opacity-75">{l.meaning}</span>
              </span>
            </Chip>
          ))}
        </div>
        {locked && (
          <p className="text-[13px] text-soft">
            Family-safe only is on. <button type="button" onClick={() => go('setup')} className="min-h-11 font-semibold text-gold underline">Change it in Setup</button>.
          </p>
        )}
      </Section>

      <div className="flex-1 lg:hidden" />

      <div className="flex flex-col gap-2.5">
        {cta === 'error' && (
          <p role="alert" className="text-center text-[13px] text-accent-ink">Couldn't load this week's list. Check your connection.</p>
        )}
        {ready && catalog.data.sample && (
          <p className="text-center text-[13px] text-muted">Showing sample data until the weekly fetch runs.</p>
        )}
        {cta === 'noplatforms' ? (
          <button type="button" onClick={() => go('setup')} className="min-h-11 text-sm font-semibold text-gold underline">
            {platformsLabel}
          </button>
        ) : (
          cta !== 'error' && <p className="text-center text-[13px] text-muted">{platformsLabel}</p>
        )}
        <button
          type="button"
          disabled={cta === 'loading' || cta === 'noplatforms'}
          aria-busy={cta === 'loading' || undefined}
          onClick={cta === 'error' ? () => window.location.reload() : showPicks}
          className="relative flex min-h-[62px] flex-col items-center justify-center rounded-2xl bg-linear-to-b from-cta-from to-cta-to py-2 text-cta-ink shadow-[0_10px_30px_rgba(242,181,68,0.25)] transition-[filter] hover:brightness-105 disabled:bg-chip disabled:bg-none disabled:text-soft disabled:shadow-none disabled:hover:brightness-100"
        >
          <span className="flex items-center gap-2.5 text-lg leading-tight font-bold">
            {cta === 'ready' && (
              <span aria-hidden="true" className="relative text-xl">
                <span className="steam" /><span className="steam" /><span className="steam" />
                🍜
              </span>
            )}
            {cta === 'error' ? 'Try again' : cta === 'loading' ? 'Loading picks…' : 'Show me picks'}
          </span>
          {cta === 'ready' && <span className="text-xs font-medium">Itadakimasu! (let's eat)</span>}
        </button>
      </div>
      </div>
      {projecting && (
        <div aria-hidden="true" className="projector">
          <div className="projector-beam" />
          <div className="projector-lamp" />
        </div>
      )}
    </main>
  )
}

function FeedbackButton({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card text-sm font-semibold transition-colors hover:border-gold"
    >
      {children}
    </button>
  )
}
