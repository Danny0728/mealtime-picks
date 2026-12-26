// Home screen: the old "Family-safe only: on" was switched off (see
// migrateSettings). Stays until answered; Escape does not close it.
import { useId } from 'react'

export default function FamilySafeNote({ onTurnOn, onKeepOff }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 rounded-2xl border border-hair bg-card p-4">
      <h2 id={titleId} className="text-[15px] font-semibold">"Family-safe only" is now off</h2>
      <p className="text-[13px] leading-snug text-soft">
        It was on before this update. Now you choose how spicy the picks are each time. Turn it back on to see only Sweet picks, for all ages.
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          onClick={onTurnOn}
          className="min-h-11 rounded-xl border border-gold bg-card px-3 text-sm font-semibold text-gold hover:bg-chip"
        >
          Turn it back on
        </button>
        <button type="button" onClick={onKeepOff} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-soft hover:text-ink">
          Keep it off
        </button>
      </div>
    </section>
  )
}
