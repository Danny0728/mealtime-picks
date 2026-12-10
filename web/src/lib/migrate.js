// Moving house: the app used to live on GitHub Pages and now lives on
// Firebase Hosting (so sign-in works on iPhone, iPad and Safari). Browser
// storage doesn't follow a site to a new address, so the old address's
// redirect page packs this device's store into the link (#import=…, gzip +
// base64url; a fragment never reaches any server) and the app unpacks it
// here on arrival. See pages-redirect/index.html for the packing side.
import { KEY, normalize, save } from './store.js'
import { mergeStores } from './merge.js'

const PREFIX = '#import='

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
}

// In chunks: spreading a long array into one call overflows the stack.
function toB64url(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

// The same packing the redirect page does (kept here for the tests).
export async function packStore(json) {
  return toB64url(await pipe(new TextEncoder().encode(json), new CompressionStream('gzip')))
}

export async function unpackStore(packed) {
  return JSON.parse(new TextDecoder().decode(await pipe(fromB64url(packed), new DecompressionStream('gzip'))))
}

// What this device should keep: the imported store, merged with one already
// here (someone who visited the new address first loses nothing).
export function combine(existing, imported) {
  if (!existing?.settings?.onboarded) return imported
  return mergeStores(existing, imported)
}

// Runs once before the app starts. Any failure just leaves things as they are.
export async function importFromOldSite() {
  if (!location.hash.startsWith(PREFIX)) return
  try {
    const imported = normalize(await unpackStore(location.hash.slice(PREFIX.length)))
    let existing = null
    try {
      const raw = localStorage.getItem(KEY)
      existing = raw ? normalize(JSON.parse(raw)) : null
    } catch {
      // nothing usable here yet
    }
    save(combine(existing, imported))
  } catch (e) {
    console.error('Bringing data over from the old address failed:', e)
  } finally {
    history.replaceState(null, '', location.pathname + location.search + '#/pick')
  }
}
