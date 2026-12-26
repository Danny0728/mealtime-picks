// The family-safe rule checked against the catalogue that actually ships.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pick, certAge, AGE_TIERS, SAFE_CHANNELS, UNSAFE_IDS, LEVELS, levelOf } from './picker.js'

const { items } = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'))

// Can this title come up at all, whatever the platform, language or length?
const eligible = (it, who, familySafe = false) => {
  const settings = { platforms: it.providers, languages: [it.lang], familySafe }
  return pick({ items: [it] }, { settings }, { time: 'any', moods: [], who }, () => 0.9).picks.length > 0
}

// Matched by id: another title can share a name.
for (const [name, id] of [['Afsos', 99109], ['True Detective', 46648], ['Mr. Robot', 62560], ['Law & Order: Special Victims Unit', 2734], ['Band of Brothers', 4613], ['2 Broke Girls', 39340]]) {
  const found = items.filter((it) => it.id === `tmdb:tv:${id}`)
  // The catalogue is rebuilt daily, so a title may be gone.
  test(`${name} is never picked at Sweet`, { skip: found.length === 0 && 'not in this catalogue' }, () => {
    for (const it of found) assert.equal(eligible(it, 'sweet'), false)
  })
}

for (const [name, id] of [['Afsos', 99109], ["The Handmaid's Tale", 69478], ['The Walking Dead', 1402], ['Shameless', 34307], ['Sex and the City', 105]]) {
  const found = items.filter((it) => it.id === `tmdb:tv:${id}`)
  test(`${name} is not in Sweet or Tangy, nor anywhere with Family-safe only`, { skip: found.length === 0 && 'not in this catalogue' }, () => {
    for (const it of found) {
      assert.deepEqual([eligible(it, 'sweet'), eligible(it, 'tangy')], [false, false])
      assert.deepEqual(LEVELS.filter((l) => eligible(it, l.id, true)).map((l) => l.id), [])
    }
  })
}

// ADR 0001, Amendment C (rule 1, kept by Amendment E): TMDB's Indian "U" on TV
// proves nothing on its own.
test('a show without a kids genre or a US rating is in Sweet only when reviewed as any-age', () => {
  const unproven = items.filter((it) => it.kind === 'tv' && certAge(it.certUS) === null && !it.genres?.some((g) => g === 'Family' || g === 'Kids'))
  assert.deepEqual(unproven.filter((it) => AGE_TIERS[it.id] !== 'all' && eligible(it, 'sweet')).map((it) => it.name), [])
})

test('the fetcher\'s `safe` and the picker\'s Sweet rule agree on every title', () => {
  // `safe: true` leaves the decision to the picker's own rule.
  // A YouTube video the fetcher alone calls unsafe (found by search, not through
  // its channel) is harmless: the picker honours `safe: false`.
  const compared = items.filter((it) => it.kind !== 'youtube' || it.safe)
  assert.deepEqual(compared.filter((it) => it.safe !== eligible({ ...it, safe: true }, 'sweet')).map((it) => it.name), [])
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
  // Certificates are blanked, so this holds even once every title is rated.
  assert.ok(items.some((it) => AGE_TIERS[it.id] === 'all' && eligible({ ...it, cert: '', certUS: '', safe: true }, 'sweet')))
})

test('unrated titles stay out of each level milder than their reviewed tier', () => {
  for (const [level, tiers] of [['sweet', ['all']], ['tangy', ['all', '13']], ['masaledar', ['all', '13', '16']]]) {
    assert.deepEqual(unrated.filter((it) => !tiers.includes(AGE_TIERS[it.id]) && eligible(it, level)).map((it) => it.name), [], level)
  }
})

// ADR 0001, Amendment E. The catalogue may carry no US ratings yet, so each
// one a live fetch could add is tried on every reviewed title.
test('no US rating makes a reviewed title milder than its tier', () => {
  const heat = (id) => LEVELS.findIndex((l) => l.id === id)
  const tierLevel = { all: 'sweet', 13: 'tangy', 16: 'masaledar', 18: 'spicy' }
  const reviewed = items.filter((it) => AGE_TIERS[it.id])
  assert.ok(reviewed.length > 0)
  // `safe: true` leaves the decision to the picker's own rule.
  const milder = reviewed.filter((it) => ['G', 'PG', 'PG-13', 'TV-Y', 'TV-PG', 'TV-14', 'R', 'TV-MA'].some(
    (certUS) => heat(levelOf({ ...it, certUS, safe: true })) < heat(tierLevel[AGE_TIERS[it.id]])))
  assert.equal(milder.length, 0, `${milder.length} titles, such as ${milder.slice(0, 5).map((it) => it.name).join(', ')}`)
})

test('the picker and fetcher/age_tiers.json agree on every tier', () => {
  const reviewed = JSON.parse(readFileSync(new URL('../../../fetcher/age_tiers.json', import.meta.url), 'utf8'))
  assert.deepEqual(AGE_TIERS, Object.fromEntries(Object.entries(reviewed).map(([id, t]) => [id, t.tier])))
})

// Round 3 reviews. The catalogue is rebuilt daily, so only titles still in it
// are checked.
const listed = (movies, shows = '') => {
  const ids = new Set([...movies.split(' ').map((n) => `tmdb:movie:${n}`), ...shows.split(' ').filter(Boolean).map((n) => `tmdb:tv:${n}`)])
  const found = items.filter((it) => ids.has(it.id))
  assert.ok(found.length > 0)
  return found
}

test('films reviewed as older than any-age are not in Sweet', () => {
  const films = listed(
    '687090 31977 894803 584270 368330 313646 11807 237214 247645 127501 117751 318299 456558 426024 606050 15772 ' +
    '465958 652601 264066 11 1244492 671 557 558 462718 140607 1295026 206324 564221 19625 645484 ' +
    '135718 1149791 388333 191714 11518 534075 14752 353898 168245 41053 917 653221 611594 208036 596650 241882 ' +
    '362045 12259 545273 1267244 26237 4254')
  assert.deepEqual(films.filter((it) => eligible(it, 'sweet')).map((it) => it.name), [])
})

// ADR 0001, Amendment F. Comments can change on any fetch, so `aspects` is
// stripped: only the tier decides here.
test('the family animation films the owner rated any-age are in Sweet', () => {
  // The Lion King, The Incredibles, Coco, Spider-Man: Into the Spider-Verse.
  const ids = [8587, 9806, 354912, 324857].map((n) => `tmdb:movie:${n}`)
  assert.deepEqual(ids.map((id) => AGE_TIERS[id]), ['all', 'all', 'all', 'all'])
  const films = items.filter((it) => ids.includes(it.id))
  assert.deepEqual(films.filter((it) => !eligible({ ...it, aspects: undefined, safe: true }, 'sweet')).map((it) => it.name), [])
})

test('titles moved out of Masaledar show at Spicy only', () => {
  const moved = listed(
    '15067 158503 262543 553837 561118 595633 620883 662237 669671 81782 ' +
    '1041054 1139817 1241634 1064835',
    '105521 1100 135340 1395 1416 1639 18165 221851 2288 229480 2691 31917 32226 34524 37863 39351 4087 43348 ' +
    '46896 46952 48866 58841 61192 62285 63174 67198 69050 71914 73375 83095 ' +
    '75219 279339 154825 87108 72517 110249 88177 240411 1434 60622 132117 99494 90260 87030 35610 1436 72305 ' +
    '282394 230034 126098 218539 107113 69740 64068 100729 283609 203832 114796 156484 220542 62104 75006 ' +
    '259837 203737 46296')
  assert.deepEqual(moved.filter((it) => eligible(it, 'masaledar') || !eligible(it, 'spicy')).map((it) => it.name), [])
})

// The picker keeps its own copy of two fetcher settings the catalogue doesn't carry.
test('the picker and fetcher/config.json agree on blocked titles and trusted channels', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../../fetcher/config.json', import.meta.url), 'utf8'))
  assert.deepEqual([...UNSAFE_IDS].sort(), [...cfg.unsafeIds].sort())
  assert.deepEqual([...SAFE_CHANNELS].sort(), cfg.youtube.curatedChannels.filter((c) => c.familySafe).map((c) => c.name).sort())
})
