// The family-safe rule checked against the catalogue that actually ships.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pick, AGE_TIERS, SAFE_CHANNELS, UNSAFE_IDS } from './picker.js'

const { items } = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'))

// Can this title come up at all, whatever the platform, language or length?
const eligible = (it, who, familySafe = false) => {
  const settings = { platforms: it.providers, languages: [it.lang], familySafe }
  return pick({ items: [it] }, { settings }, { time: 'any', moods: [], who }, () => 0.9).picks.length > 0
}

for (const name of ['Afsos', 'True Detective', 'Mr. Robot', 'Law & Order: Special Victims Unit', 'Band of Brothers', '2 Broke Girls']) {
  const found = items.filter((it) => it.name === name)
  // The catalogue is rebuilt daily, so a title may be gone.
  test(`${name} is never picked for Whole gang`, { skip: found.length === 0 && 'not in this catalogue' }, () => {
    for (const it of found) assert.equal(eligible(it, 'all'), false)
  })
}

test('Whole gang still has titles to choose from', (t) => {
  const count = (who, safe) => {
    const ok = items.filter((it) => eligible(it, who, safe))
    const lang = (l) => ok.filter((it) => it.lang === l).length
    return `${ok.length} (hi ${lang('hi')}, en ${lang('en')}, mr ${lang('mr')})`
  }
  t.diagnostic(`eligible of ${items.length}: Whole gang ${count('all')}; Teens ${count('13')}; Kids asleep ${count('18')}`)
  assert.ok(items.some((it) => eligible(it, 'all')))
})

test('every film and series can be watched in some mode', () => {
  const lost = items.filter((it) => it.kind !== 'youtube' && !['all', '13', '18'].some((who) => eligible(it, who)))
  assert.deepEqual(lost.map((it) => it.name), [])
})

const unrated = items.filter((it) => it.kind !== 'youtube' && !it.cert && !it.certUS)

test('a reviewed any-age title without a certificate is in Whole gang', () => {
  assert.ok(unrated.some((it) => AGE_TIERS[it.id] === 'all' && eligible(it, 'all')))
})

test('unrated titles stay out of Whole gang unless reviewed as any age', () => {
  assert.deepEqual(unrated.filter((it) => AGE_TIERS[it.id] !== 'all' && eligible(it, 'all')).map((it) => it.name), [])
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
