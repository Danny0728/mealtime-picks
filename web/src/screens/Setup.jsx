import { useEffect, useRef, useState } from 'react'
import { ALL_LANGUAGES, ALL_PLATFORMS, exportBackup, importBackup } from '../lib/store.js'
import { preload } from '../lib/sync.js'
import { coverage, coverageNote, isLow } from '../lib/coverage.js'
import { Chip, Section } from '../components/ui.jsx'
import Backdrop from '../components/Backdrop.jsx'

const THEMES = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

const STATUS = {
  synced: 'Synced',
  pending: 'Syncing…',
  offline: 'Offline, will sync',
  error: "Couldn't sync, retrying",
}

export function Avatar({ user, size = 40 }) {
  const style = { width: size, height: size }
  if (user.photo) return <img src={user.photo} alt="" referrerPolicy="no-referrer" style={style} className="shrink-0 rounded-full object-cover" />
  return (
    <span aria-hidden="true" style={style} className="flex shrink-0 items-center justify-center rounded-full bg-sel text-sm font-bold text-sel-ink">
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function AccountSection({ account }) {
  const { user, status, error, signedOut } = account
  // Fetch Firebase's auth code as soon as the Sign-in button could be
  // tapped, not when it actually is: a cold import() right before
  // signInWithPopup is what breaks Safari's pop-up trust (see sync.js).
  useEffect(() => { preload() }, [])
  return (
    <Section title="Your account">
      <div className="flex flex-col gap-3 rounded-2xl border border-hair bg-card p-4">
        {account.checking ? (
          <div className="flex items-center gap-3">
            <span className="size-10 shrink-0 animate-pulse rounded-full bg-chip" />
            <p className="text-[14px] text-muted">Checking your account…</p>
          </div>
        ) : user ? (
          <div className="flex items-center gap-3">
            <Avatar user={user} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{user.name}</p>
              <p className={`text-[13px] ${status === 'error' ? 'text-accent-ink' : 'text-muted'}`}>{STATUS[status] ?? STATUS.synced}</p>
            </div>
            <button type="button" onClick={account.signOut} className="min-h-11 rounded-xl border border-line bg-card px-4 text-sm font-semibold transition-colors hover:border-gold">
              Sign out
            </button>
          </div>
        ) : (
          <>
            <p className="text-[14px] text-soft">Keeps your seen list, ratings and watchlist the same on all your devices.</p>
            <button type="button" onClick={account.signIn} className="min-h-12 rounded-xl bg-primary text-[15px] font-semibold text-primary-ink transition-opacity hover:opacity-90">
              Sign in with Google
            </button>
            {signedOut && (
              <p className="text-[13px] text-muted">
                This device keeps a copy.{' '}
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Clear this device? This permanently erases your watch history, ratings and watchlist stored here. This cannot be undone.')) account.clearDevice()
                  }}
                  className="font-semibold text-gold underline"
                >
                  Clear this device
                </button>
              </p>
            )}
          </>
        )}
        {error && <p className="text-[13px] text-accent-ink">{error}</p>}
      </div>
    </Section>
  )
}

export default function Setup({ store, update, go, catalog, account }) {
  const fileRef = useRef(null)
  const [msg, setMsg] = useState(null) // { text, ok }
  const s = store.settings
  // Unknown until the catalogue has loaded: no badges before that.
  const counts = catalog.status === 'ready' ? coverage(catalog.data.items, s.platforms) : null
  const thin = counts ? ALL_LANGUAGES.filter((l) => isLow(counts, l.id)) : []

  const toggle = (key, id) =>
    update((st) => {
      const list = st.settings[key]
      st.settings[key] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
      return st
    })

  const onImport = async (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    if (!confirm("Restore this backup? It replaces the history, ratings and watchlist on this device with what's in the file.")) {
      e.target.value = ''
      return
    }
    try {
      const next = await importBackup(f)
      update(() => next)
      setMsg({ text: 'Backup restored.', ok: true })
    } catch {
      setMsg({ text: "That file isn't a Mealtime Picks backup.", ok: false })
    }
    e.target.value = ''
  }

  const backupHint = account.checking
    ? undefined
    : account.user
      ? 'Your ratings, seen list and watchlist are saved to your Google account as you go. A backup file is an extra copy, if you want one.'
      : account.available
        ? 'Everything is saved on this device only. Sign in above to have it on all your devices, or save a backup file you can restore later.'
        : 'Everything is saved on this device only. Save a backup file now and then, so you can get it back if this device is lost or cleared.'

  const done = () => {
    update((st) => {
      st.settings.onboarded = true
      return st
    })
    go('pick')
  }

  return (
    <>
    <Backdrop catalog={catalog} store={store} />
    <main className="flex min-h-full flex-1 flex-col gap-5 px-5 pt-6 pb-6 lg:mx-auto lg:my-10 lg:w-full lg:max-w-[640px] lg:flex-none lg:rounded-3xl lg:border lg:border-hair lg:bg-card/75 lg:p-10 lg:backdrop-blur-xl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">One-time setup</p>
          <h1 className="font-display text-[36px] leading-none tracking-[0.02em]">Your household</h1>
        </div>
        <button type="button" onClick={done} className="min-h-11 rounded-xl bg-primary px-[18px] text-[15px] font-semibold text-primary-ink transition-opacity hover:opacity-90">
          Done
        </button>
      </header>

      {account.available && <AccountSection account={account} />}

      <Section title="What you have">
        <div className="flex flex-col rounded-2xl border border-hair bg-card">
          {ALL_PLATFORMS.map((p, i) => (
            <label
              key={p.id}
              className={`flex min-h-[52px] cursor-pointer items-center justify-between gap-3 px-4 ${i < ALL_PLATFORMS.length - 1 ? 'border-b border-chip' : ''}`}
            >
              <span className="text-base font-medium">{p.label}</span>
              <input type="checkbox" className="size-[22px]" checked={s.platforms.includes(p.id)} onChange={() => toggle('platforms', p.id)} />
            </label>
          ))}
        </div>
      </Section>

      <Section title="Languages">
        <div className="flex flex-wrap gap-2">
          {ALL_LANGUAGES.map((l) => (
            <Chip key={l.id} on={s.languages.includes(l.id)} onClick={() => toggle('languages', l.id)}>
              <span className="flex flex-col items-center py-1 leading-tight">
                {l.label}
                {thin.includes(l) && <span className="text-[11px] font-normal">few titles yet</span>}
              </span>
            </Chip>
          ))}
        </div>
        {/* Kept in the page when empty, so the first line is announced. */}
        <div aria-live="polite" className="flex flex-col gap-1 empty:-mt-2.5">
          {thin.filter((l) => s.languages.includes(l.id)).map((l) => (
            <p key={l.id} className="text-[13px] leading-snug text-soft">{coverageNote(counts[l.id] ?? 0, l.label)}</p>
          ))}
        </div>
      </Section>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-hair bg-card px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="text-base font-semibold">Include other languages (with subtitles)</span>
          <span className="text-[13px] text-muted">K-dramas, anime, world cinema. Yours still come first.</span>
        </span>
        <input
          type="checkbox"
          className="size-[22px] shrink-0"
          checked={s.otherLanguages}
          onChange={() => update((st) => ((st.settings.otherLanguages = !st.settings.otherLanguages), st))}
        />
      </label>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-hair bg-card px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="text-base font-semibold">Family-safe only</span>
          <span className="text-[13px] text-muted">Hide anything you wouldn't watch with kids at the table</span>
        </span>
        <input
          type="checkbox"
          className="size-[22px] shrink-0"
          checked={s.familySafe}
          onChange={() => update((st) => ((st.settings.familySafe = !st.settings.familySafe), (st.settings.familySafeSet = true), st))}
        />
      </label>

      <Section title="Theme" hint="System follows your phone's light or dark setting.">
        <div className="flex flex-wrap gap-2">
          {THEMES.map((t) => (
            <Chip key={t.id} on={s.theme === t.id} onClick={() => update((st) => ((st.settings.theme = t.id), st))}>{t.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Already watched" hint="Tap the popular ones you've seen so they never come up.">
        <button
          type="button"
          disabled={catalog.status !== 'ready'}
          onClick={() => go('seen')}
          className="min-h-11 rounded-xl border border-line bg-card text-sm font-semibold transition-colors enabled:hover:border-gold disabled:opacity-50"
        >
          Mark what we've seen ({store.seen.length})
        </button>
      </Section>

      <Section title="Backup" hint={backupHint}>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => exportBackup(store)} className="min-h-11 rounded-xl border border-line bg-card text-sm font-semibold transition-colors hover:border-gold">
            Save a backup
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="min-h-11 rounded-xl border border-line bg-card text-sm font-semibold transition-colors hover:border-gold">
            Restore a backup
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onImport} />
        </div>
        {msg && <p role="status" className={`text-[13px] ${msg.ok ? 'text-good' : 'text-accent-ink'}`}>{msg.text}</p>}
      </Section>

      <p className="mt-auto text-center text-xs text-muted">
        {catalog.status === 'ready' ? catalog.data.attribution : 'Title data from TMDB. Where-to-watch data from JustWatch via TMDB.'}
      </p>
    </main>
    </>
  )
}
