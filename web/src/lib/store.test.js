import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from './store.js'

test('older backups without seen ratings still load', () => {
  const s = normalize({ version: 1, seen: ['a'], history: [] })
  assert.deepEqual(s.seen, ['a'])
  assert.deepEqual(s.seenRatings, {})
  assert.deepEqual(s.watchlist, [])
  assert.equal(s.settings.theme, 'system')
  assert.equal(s.settings.otherLanguages, true)
  assert.deepEqual(s.stamps, {})
  assert.deepEqual(s.tombs, {})
  assert.equal(s.owner, null)
})

test('a new household starts with any length', () => {
  assert.equal(normalize({}).lastAsk.time, 'any')
})

test('saved couch choices become spice levels', () => {
  const level = (who) => normalize({ lastAsk: { who } }).lastAsk.who
  assert.equal(level('all'), 'sweet')
  assert.equal(level('13'), 'tangy')
  assert.equal(level('18'), 'spicy')
  // Older still: who's watching.
  assert.equal(level('family'), 'sweet')
  assert.equal(level('kids'), 'sweet')
  assert.equal(level('adults'), 'spicy')
})

test('a saved spice level stays; a new or unknown one is Sweet', () => {
  for (const who of ['sweet', 'tangy', 'masaledar', 'spicy']) assert.equal(normalize({ lastAsk: { who } }).lastAsk.who, who)
  assert.equal(normalize({}).lastAsk.who, 'sweet')
  assert.equal(normalize({ lastAsk: { who: 'nonsense' } }).lastAsk.who, 'sweet')
})

test('a single saved mood becomes a list of moods', () => {
  assert.deepEqual(normalize({ lastAsk: { time: '30', mood: 'funny', who: 'kids' } }).lastAsk, { time: '30', moods: ['funny'], who: 'sweet' })
  assert.deepEqual(normalize({ lastAsk: { time: '30', mood: null, who: 'kids' } }).lastAsk.moods, [])
  assert.deepEqual(normalize({ lastAsk: { moods: ['funny', 'docu'] } }).lastAsk.moods, ['funny', 'docu'])
})

test('"Family-safe only" is off for a new household', () => {
  assert.equal(normalize({}).settings.familySafe, false)
})

test('"Family-safe only" is switched off for a household that never touched it', () => {
  assert.equal(normalize({ settings: { familySafe: true, onboarded: true } }).settings.familySafe, false)
})

test('"Family-safe only" stays as the household chose it', () => {
  assert.equal(normalize({ settings: { familySafe: true, familySafeSet: true } }).settings.familySafe, true)
  assert.equal(normalize({ settings: { familySafe: false, familySafeSet: true } }).settings.familySafe, false)
  // The default used to be on, so a saved "off" was a choice.
  assert.equal(normalize({ settings: { familySafe: false } }).settings.familySafe, false)
})

test('seen ratings survive a round trip', () => {
  const s = normalize({ seen: ['a'], seenRatings: { a: 'liked' } })
  assert.deepEqual(s.seenRatings, { a: 'liked' })
})
