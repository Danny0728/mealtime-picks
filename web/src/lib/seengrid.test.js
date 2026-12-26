import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SEEN_LIMIT, seenGrid, seenLine } from './seengrid.js'

const t = (id, lang, votes, o = {}) => ({ id, lang, votes, kind: 'movie', providers: ['netflix'], ...o })
const many = (lang, n) => Array.from({ length: n }, (_, i) => t(`${lang}${i}`, lang, 1000 - i))
const home = (languages, platforms = ['netflix']) => ({ languages, platforms })
const ids = (list) => list.map((i) => i.id)
const all = (g) => [...g.main, ...g.more]

const catalog = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url))).items

test('a Hindi-only home gets mostly Hindi titles from the real catalogue', () => {
  const g = all(seenGrid(catalog, home(['hi'], ['netflix', 'prime', 'youtube'])))
  assert.equal(g.length, SEEN_LIMIT)
  assert.ok(g.filter((i) => i.lang === 'hi').length > SEEN_LIMIT / 2)
  assert.ok(g.every((i) => i.kind !== 'youtube'))
  assert.equal(new Set(ids(g)).size, g.length)
})

test('two languages alternate, most votes first within each', () => {
  const items = [t('e1', 'en', 5), t('h1', 'hi', 1), t('h2', 'hi', 9), t('e2', 'en', 50)]
  assert.deepEqual(ids(seenGrid(items, home(['en', 'hi'])).main), ['h2', 'e2', 'h1', 'e1'])
})

test('a language with few titles is topped up with popular titles', () => {
  const items = [...many('ta', 2), t('p1', 'en', 5, { popular: true }), t('p2', 'en', 8, { popular: true }), t('x', 'en', 99)]
  const g = seenGrid(items, home(['ta']))
  assert.deepEqual(ids(g.main), ['ta0', 'ta1'])
  assert.deepEqual(ids(g.more), ['p2', 'p1'])
})

test('a popular title already in the grid is not listed twice', () => {
  const items = [t('a', 'en', 5, { popular: true }), t('a', 'en', 5, { popular: true })]
  assert.deepEqual(ids(all(seenGrid(items, home(['en'])))), ['a'])
})

test('the limit is 40, shared between languages', () => {
  const g = seenGrid([...many('hi', 60), ...many('en', 60), t('p', 'mr', 1, { popular: true })], home(['hi', 'en']))
  assert.equal(SEEN_LIMIT, 40)
  assert.equal(g.main.length, 40)
  assert.equal(g.more.length, 0)
  assert.equal(g.main.filter((i) => i.lang === 'hi').length, 20)
})

test('a short language gives its turns to the others', () => {
  const g = seenGrid([...many('hi', 60), ...many('mr', 1)], home(['hi', 'mr']))
  assert.deepEqual(ids(g.main).slice(0, 3), ['hi0', 'mr0', 'hi1'])
  assert.equal(g.main.length, 40)
})

test('only the household platforms, and never YouTube', () => {
  const items = [t('n', 'hi', 1), t('z', 'hi', 9, { providers: ['zee5'], popular: true }), t('y', 'hi', 9, { kind: 'youtube', providers: ['youtube'], popular: true })]
  assert.deepEqual(ids(all(seenGrid(items, home(['hi'], ['netflix', 'youtube'])))), ['n'])
  assert.deepEqual(all(seenGrid(items, home(['hi'], []))), [])
})

test('the line names the chosen languages in the grid, in Setup order', () => {
  const g = (...langs) => ({ main: langs.map((l) => t(l, l, 1)), more: [] })
  assert.equal(seenLine(g('mr', 'en', 'hi'), ['mr', 'en', 'hi'], 2), 'Popular in Hindi, English and Marathi. 2 marked.')
  assert.equal(seenLine(g('hi', 'en'), ['en', 'hi', 'ta'], 0), 'Popular in Hindi and English. 0 marked.')
  assert.equal(seenLine(g('hi'), ['hi'], 1), 'Popular in Hindi. 1 marked.')
  assert.equal(seenLine(g('en'), ['ta'], 2), 'Popular titles. 2 marked.')
})
