// The one-time "sign in to keep your ratings" nudge on the home screen. Its
// dismissal lives in its own key, outside the store, so backup and sync
// formats don't change.

export const NUDGE_KEY = 'mealtime-picks:nudge'

const hasLiked = (store) =>
  store.history.some((h) => h.feedback === 'liked') || Object.values(store.seenRatings).includes('liked')

// `asking`: the "Last time" card is waiting for an answer (one question at a time).
export function shouldNudge({ store, account, dismissed, asking }) {
  return account.available && !account.checking && !account.user && !dismissed && !asking && hasLiked(store)
}

// `storage` is a function because merely touching localStorage can throw when
// it's blocked; the dismissal then lasts for this session only.
export function nudgeDismissal(storage = () => localStorage) {
  let session = false
  return {
    read() {
      try {
        return session || Boolean(storage().getItem(NUDGE_KEY))
      } catch {
        return session
      }
    },
    remember() {
      session = true
      try {
        storage().setItem(NUDGE_KEY, 'dismissed')
      } catch {
        // Blocked or full: remembered until the app is closed.
      }
    },
  }
}
