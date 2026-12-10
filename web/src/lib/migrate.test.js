import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combine, packStore, unpackStore } from './migrate.js'
import { emptyStore } from './store.js'

test('a store survives packing into a link and back', async () => {
  const store = { ...emptyStore(), seen: ['tmdb:tv:1'], watchlist: [{ id: 'tmdb:movie:2', name: 'Bonus', at: 5 }] }
  const packed = await packStore(JSON.stringify(store))
  assert.match(packed, /^[A-Za-z0-9_-]+$/) // safe in a URL fragment
  assert.deepEqual(await unpackStore(packed), store)
})

test('a big history still packs (no stack overflow) and shrinks', async () => {
  const history = Array.from({ length: 3000 }, (_, i) => ({ id: `tmdb:movie:${i}`, status: 'shown', feedback: null, at: i, session: 's' }))
  const json = JSON.stringify({ ...emptyStore(), history })
  const packed = await packStore(json)
  assert.ok(packed.length < json.length / 3)
  assert.equal((await unpackStore(packed)).history.length, 3000)
})

test('nothing set up here yet: take the imported store as it is', () => {
  const imported = { ...emptyStore(), seen: ['a'] }
  assert.equal(combine(null, imported), imported)
  assert.equal(combine(emptyStore(), imported), imported) // not onboarded
})

test('already set up here: merge, so neither side loses anything', () => {
  const here = { ...emptyStore(), seen: ['a'] }
  here.settings.onboarded = true
  const imported = { ...emptyStore(), seen: ['b'] }
  imported.settings.onboarded = true
  assert.deepEqual([...combine(here, imported).seen].sort(), ['a', 'b'])
})
