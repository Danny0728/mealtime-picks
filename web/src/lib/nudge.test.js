import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NUDGE_KEY, shouldNudge, nudgeDismissal } from './nudge.js'

const account = { available: true, checking: false, user: null }
const liked = { history: [{ id: 'a', feedback: 'liked' }], seenRatings: {} }
const show = (o = {}) => shouldNudge({ store: liked, account, dismissed: false, asking: false, ...o })

test('shown after the first like on a Last time card', () => assert.equal(show(), true))

test('shown after the first like on a title marked as seen', () =>
  assert.equal(show({ store: { history: [], seenRatings: { a: 'liked' } } }), true))

test('not shown before any like', () =>
  assert.equal(show({ store: { history: [{ id: 'a', feedback: null }], seenRatings: {} } }), false))

test('not shown after only a dislike', () =>
  assert.equal(show({ store: { history: [{ id: 'a', feedback: 'disliked' }], seenRatings: { b: 'disliked', c: 'ok' } } }), false))

test('not shown when signed in', () => assert.equal(show({ account: { ...account, user: { uid: 'u' } } }), false))

test('not shown while checking the account', () => assert.equal(show({ account: { ...account, checking: true } }), false))

test('not shown when sign-in is unavailable', () => assert.equal(show({ account: { ...account, available: false } }), false))

test('not shown once dismissed', () => assert.equal(show({ dismissed: true }), false))

test('waits while the Last time card is asking', () => assert.equal(show({ asking: true }), false))

const memory = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }
}

test('the dismissal is remembered on the device in its own key', () => {
  const storage = memory()
  const first = nudgeDismissal(() => storage)
  assert.equal(first.read(), false)
  first.remember()
  assert.ok(storage.getItem(NUDGE_KEY))
  assert.equal(nudgeDismissal(() => storage).read(), true)
})

test('with storage blocked the dismissal lasts for the session', () => {
  const d = nudgeDismissal(() => {
    throw new Error('blocked')
  })
  assert.equal(d.read(), false)
  d.remember()
  assert.equal(d.read(), true)
})
