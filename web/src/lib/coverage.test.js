import test from 'node:test'
import assert from 'node:assert/strict'
import { LOW_COVERAGE, coverage, isLow, coverageNote } from './coverage.js'

const t = (lang, providers, kind = 'movie') => ({ lang, providers, kind })
const items = [
  t('ta', ['netflix']),
  t('ta', ['prime'], 'tv'),
  t('ta', ['netflix', 'prime']),
  t('ml', ['zee5']),
  t('ta', ['youtube'], 'youtube'),
]

test('counts film and TV titles on the chosen platforms, each once', () => {
  assert.deepEqual(coverage(items, ['netflix']), { ta: 2 })
  assert.deepEqual(coverage(items, ['netflix', 'prime']), { ta: 3 })
})

test('ignores YouTube videos', () => {
  assert.deepEqual(coverage(items, ['youtube']), {})
})

test('counts all platforms when none are chosen', () => {
  assert.deepEqual(coverage(items, []), { ta: 3, ml: 1 })
})

test('39 titles is low coverage, 40 is not, and none at all is', () => {
  const many = (n) => coverage(Array.from({ length: n }, () => t('te', ['netflix'])), ['netflix'])
  assert.equal(LOW_COVERAGE, 40)
  assert.equal(isLow(many(39), 'te'), true)
  assert.equal(isLow(many(40), 'te'), false)
  assert.equal(isLow(many(0), 'te'), true)
})

test('the note gives the real number', () => {
  assert.equal(coverageNote(9, 'Tamil'), 'Only 9 Tamil titles on your platforms so far. We add more as we find them.')
  assert.equal(coverageNote(1, 'Telugu'), 'Only 1 Telugu title on your platforms so far. We add more as we find them.')
  assert.equal(coverageNote(0, 'Malayalam'), 'No Malayalam titles on your platforms yet.')
})
