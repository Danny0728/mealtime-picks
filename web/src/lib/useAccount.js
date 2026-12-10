// The signed-in person and their sync status, wired to the app's store.
// Does nothing (and loads no Firebase code) until firebase-config.js is set.
import { useEffect, useRef, useState } from 'react'
import { pushLocal, signIn, signOut, startSync, syncAvailable, watchAuth } from './sync.js'
import { emptyStore } from './store.js'

const USER_KEY = 'mealtime-picks:user'
const SIGN_IN_TIMEOUT_MS = 25000

function rememberUser(u) {
  try {
    if (u) localStorage.setItem(USER_KEY, JSON.stringify(u))
    else localStorage.removeItem(USER_KEY)
  } catch {
    // Storage blocked: nothing to recall, so Setup shows "Checking your account…" instead.
  }
}

function readRemembered() {
  try {
    const u = JSON.parse(localStorage.getItem(USER_KEY))
    return u?.uid ? u : null
  } catch {
    return null
  }
}

// The person last signed in here, if they match whose data this device holds
// (before the first sync the device has no owner yet, so anyone remembered counts).
function recalledUser(owner) {
  const u = readRemembered()
  return u && (!owner || u.uid === owner) ? u : null
}

export function useAccount(store, setStore) {
  const available = syncAvailable()
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('synced')
  const [error, setError] = useState('')
  const [signedOut, setSignedOut] = useState(false)
  const storeRef = useRef(store)
  const fromRemote = useRef(null) // the store sync just applied: don't send it back
  storeRef.current = store

  // Firebase loads only on devices that have signed in before or once someone
  // taps Sign in, never just on opening. "Signed in before" is remembered the
  // moment Google confirms it, not when the first sync finishes: if Firestore
  // can't be reached, a reload must still find the person signed in.
  const [asked, setAsked] = useState(false)
  const [remembered] = useState(() => Boolean(readRemembered()))
  const active = available && (Boolean(store.owner) || remembered || asked)
  // Firebase takes a moment to restore a sign-in after a reload. Until it
  // answers, show the person last seen here instead of a Sign in button.
  const [checking, setChecking] = useState(active)
  useEffect(() => {
    if (!active) return
    let stop = () => {}
    let cancelled = false
    const onUser = (u) => {
      setUser(u)
      setChecking(false)
      rememberUser(u)
    }
    watchAuth(onUser)
      .then((unsub) => (cancelled ? unsub() : (stop = unsub)))
      .catch(() => setChecking(false)) // Firebase didn't load (e.g. offline): stop waiting
    return () => {
      cancelled = true
      stop()
    }
  }, [active])

  useEffect(() => {
    if (!user) return
    let stop = () => {}
    let cancelled = false
    startSync(user.uid, {
      getLocal: () => storeRef.current,
      setLocal: (s) => {
        fromRemote.current = s
        setStore(s)
      },
      onStatus: setStatus,
    }).then((fn) => (cancelled ? fn() : (stop = fn)))
    return () => {
      cancelled = true
      stop()
    }
  }, [user, setStore])

  useEffect(() => {
    if (user && store !== fromRemote.current) pushLocal(user.uid, store)
  }, [user, store])

  const lastUser = checking ? recalledUser(store.owner) : null
  return {
    available,
    // Sync itself only ever runs for the confirmed `user`, never the recalled one.
    user: user ?? lastUser,
    // Still waiting on Firebase with no one to recall: show neither person nor Sign in.
    checking: checking && !user && !lastUser,
    status: user || !lastUser ? status : 'pending',
    error,
    signedOut,
    signIn: async () => {
      setError('')
      setAsked(true)
      try {
        await Promise.race([
          signIn(),
          new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('Sign-in timed out'), { code: 'timeout' })), SIGN_IN_TIMEOUT_MS)),
        ])
        setSignedOut(false)
      } catch (e) {
        const code = e?.code ?? ''
        if (code.includes('popup-blocked')) setError('Pop-up blocked. Allow pop-ups, or open the app in your browser to sign in.')
        else if (code.includes('unauthorized-domain')) setError(`Sign-in isn't allowed from ${location.hostname}. Open the app at localhost or its usual web address.`)
        else if (code.includes('network-request-failed')) setError("Couldn't reach Google. Check your connection and try again.")
        // Apple's browser engine (every browser on iPhone/iPad, Safari on Mac)
        // blocks the cross-site storage the sign-in window needs while the app
        // and Firebase's sign-in page are on different sites. Usually the
        // window just closes (popup-closed); if it doesn't even get that far,
        // it hangs instead, which the timeout above turns into the same
        // message rather than leaving the tap looking like it did nothing.
        else if ((code.includes('popup-closed') || code === 'timeout') && appleWebKit()) setError("Sign-in didn't finish. On iPhone, iPad and Safari it can't work yet; use Chrome on a computer or Android for now.")
        else if (code === 'timeout') setError("Sign-in didn't finish. Try again.")
        else if (!code.includes('popup-closed') && !code.includes('cancelled-popup')) setError(`Couldn't sign in (${code || 'unknown error'}). Try again.`)
      }
    },
    signOut: async () => {
      await signOut()
      setSignedOut(true)
    },
    // For shared devices: forget the signed-out person's copy.
    clearDevice: () => {
      setStore(emptyStore())
      setSignedOut(false)
      setAsked(false)
      setUser(null)
    },
  }
}

// iPhone/iPad (any browser) or Safari on a Mac.
function appleWebKit() {
  const ua = navigator.userAgent
  const ios = /iP(hone|ad|od)/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox|Android/.test(ua)
  return ios || safari
}
