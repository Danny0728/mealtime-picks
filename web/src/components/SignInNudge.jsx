// Home screen: ratings live on this device only until someone signs in. It
// sits in the page, never takes focus by itself and never blocks anything.
import { useEffect, useId, useState } from 'react'
import { preload } from '../lib/sync.js'

// `tried`: this nudge's own sign-in attempt, so an old error from Setup stays there.
export default function SignInNudge({ account, tried, onTry, onDismiss }) {
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  // Without this, some browsers block the Google window (see sync.js).
  useEffect(() => { preload() }, [])

  const signIn = async () => {
    if (busy) return
    setBusy(true)
    onTry()
    await account.signIn()
    setBusy(false)
  }

  return (
    <section
      aria-labelledby={titleId}
      onKeyDown={(e) => { if (e.key === 'Escape') onDismiss() }}
      className="flex flex-col gap-3 rounded-2xl border border-hair bg-card p-4"
    >
      <h2 id={titleId} className="text-[15px] font-semibold">Keep your ratings on every device</h2>
      <p className="text-[13px] leading-snug text-soft">
        They're only on this device for now. Sign in and they'll be on your other phones and laptops too.
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          aria-disabled={busy || undefined}
          onClick={signIn}
          className="min-h-11 rounded-xl border border-gold bg-card px-3 text-sm font-semibold text-gold hover:bg-chip"
        >
          {busy ? 'Opening Google…' : 'Sign in with Google'}
        </button>
        <button type="button" onClick={onDismiss} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-soft hover:text-ink">
          Not now
        </button>
      </div>
      {tried && account.error && <p role="alert" className="text-[13px] text-accent-ink">{account.error}</p>}
    </section>
  )
}
