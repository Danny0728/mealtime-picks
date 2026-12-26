// The family-safe rule checked against the catalogue that actually ships.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pick, certAge, AGE_TIERS, SAFE_CHANNELS, UNSAFE_IDS, LEVELS } from './picker.js'

const { items } = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'))

// Can this title come up at all, whatever the platform, language or length?
const eligible = (it, who, familySafe = false) => {
  const settings = { platforms: it.providers, languages: [it.lang], familySafe }
  return pick({ items: [it] }, { settings }, { time: 'any', moods: [], who }, () => 0.9).picks.length > 0
}

for (const name of ['Afsos', 'True Detective', 'Mr. Robot', 'Law & Order: Special Victims Unit', 'Band of Brothers', '2 Broke Girls']) {
  const found = items.filter((it) => it.name === name)
  // The catalogue is rebuilt daily, so a title may be gone.
  test(`${name} is never picked at Sweet`, { skip: found.length === 0 && 'not in this catalogue' }, () => {
    for (const it of found) assert.equal(eligible(it, 'sweet'), false)
  })
}

for (const name of ['Afsos', "The Handmaid's Tale", 'The Walking Dead', 'Shameless', 'Sex and the City']) {
  const found = items.filter((it) => it.name === name)
  test(`${name} is not in Sweet or Tangy, nor anywhere with Family-safe only`, { skip: found.length === 0 && 'not in this catalogue' }, () => {
    for (const it of found) {
      assert.deepEqual([eligible(it, 'sweet'), eligible(it, 'tangy')], [false, false])
      assert.deepEqual(LEVELS.filter((l) => eligible(it, l.id, true)).map((l) => l.id), [])
    }
  })
}

// ADR 0001, Amendment C: TMDB's Indian "U" on TV proves nothing on its own.
test('a show without a kids genre or a US rating is in Sweet only when reviewed as any-age', () => {
  const unproven = items.filter((it) => it.kind === 'tv' && certAge(it.certUS) === null && !it.genres?.some((g) => g === 'Family' || g === 'Kids'))
  assert.ok(unproven.length > 0)
  assert.deepEqual(unproven.filter((it) => AGE_TIERS[it.id] !== 'all' && eligible(it, 'sweet')).map((it) => it.name), [])
})

test('the fetcher\'s `safe` and the picker\'s Sweet rule agree on every title', () => {
  // `safe: true` leaves the decision to the picker's own rule.
  assert.deepEqual(items.filter((it) => it.safe !== eligible({ ...it, safe: true }, 'sweet')).map((it) => it.name), [])
})

test('every title is reachable at Spicy', () => {
  assert.deepEqual(items.filter((it) => !eligible(it, 'spicy')).map((it) => it.name), [])
})

test('each level holds everything in the milder ones and adds to it', (t) => {
  const at = LEVELS.map((l) => items.filter((it) => eligible(it, l.id)))
  t.diagnostic(`eligible of ${items.length}: ${LEVELS.map((l, i) => `${l.label} ${at[i].length}`).join('; ')}`)
  for (let i = 1; i < at.length; i++) {
    const here = new Set(at[i])
    assert.deepEqual(at[i - 1].filter((it) => !here.has(it)).map((it) => it.name), [])
    assert.ok(at[i].length > at[i - 1].length, `${LEVELS[i].label} adds nothing`)
  }
  assert.ok(at[0].length > 0)
})

const unrated = items.filter((it) => it.kind !== 'youtube' && !it.cert && !it.certUS)

test('a reviewed any-age title without a certificate is in Sweet', () => {
  assert.ok(unrated.some((it) => AGE_TIERS[it.id] === 'all' && eligible(it, 'sweet')))
})

test('unrated titles stay out of each level milder than their reviewed tier', () => {
  for (const [level, tiers] of [['sweet', ['all']], ['tangy', ['all', '13']], ['masaledar', ['all', '13', '16']]]) {
    assert.deepEqual(unrated.filter((it) => !tiers.includes(AGE_TIERS[it.id]) && eligible(it, level)).map((it) => it.name), [], level)
  }
})

test('the picker and fetcher/age_tiers.json agree on every tier', () => {
  const reviewed = JSON.parse(readFileSync(new URL('../../../fetcher/age_tiers.json', import.meta.url), 'utf8'))
  assert.deepEqual(AGE_TIERS, Object.fromEntries(Object.entries(reviewed).map(([id, t]) => [id, t.tier])))
})

// The picker keeps its own copy of two fetcher settings the catalogue doesn't carry.
test('the picker and fetcher/config.json agree on blocked titles and trusted channels', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../../fetcher/config.json', import.meta.url), 'utf8'))
  assert.deepEqual([...UNSAFE_IDS].sort(), [...cfg.unsafeIds].sort())
  assert.deepEqual([...SAFE_CHANNELS].sort(), cfg.youtube.curatedChannels.filter((c) => c.familySafe).map((c) => c.name).sort())
})
