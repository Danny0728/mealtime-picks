import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pick, fit, timeById, updateWeights, certAge, DEFAULT_WEIGHTS, AGE_TIERS, LEVELS, levelOf, isFresh, daysOld } from './picker.js'

const item = (id, o) => ({
  id, kind: 'movie', name: id, lang: 'hi', providers: ['netflix'], safe: true,
  q: 0.5, gem: 0.5, moods: { feelgood: 0.6 }, sim: [], genres: ['Comedy'], runtime: 50, ...o,
})

const store = (o = {}) => ({
  settings: { platforms: ['netflix', 'youtube'], languages: ['hi', 'en'], familySafe: false },
  history: [], seen: [], saved: [], ...o,
})

const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length] }

test('fit: series fill the slot with episodes, long films are out', () => {
  assert.equal(fit({ kind: 'tv', epMin: 24 }, timeById('45')).episodes, 2)
  assert.equal(fit({ kind: 'movie', runtime: 150 }, timeById('45')).score, 0)
})

test('filters platforms, language, safety and already-seen', () => {
  const cat = { items: [
    item('ok', { cert: 'U' }),
    item('prime', { providers: ['prime'] }),
    item('tamil', { lang: 'ta' }),
    item('unsafe', { safe: false }),
    item('seen'),
  ] }
  const s = store({ seen: ['seen'] })
  s.settings.otherLanguages = false
  const { picks } = pick(cat, s, { time: '45', mood: null, who: 'sweet' }, seq(0.9))
  assert.deepEqual(picks.map((p) => p.items[0].id), ['ok'])
})

test('vault titles get a small boost and say so, but still obey filters', () => {
  const cat = { items: [item('vaulted', { q: 0.5, genres: ['Drama'] }), item('other', { q: 0.55, genres: ['Comedy'] }), item('tamil', { lang: 'ta', q: 0.5 })] }
  const s = store({ vault: ['vaulted', 'tamil'] })
  s.settings.otherLanguages = false
  const { picks } = pick(cat, s, { time: 'any', moods: [], who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].items[0].id, 'vaulted')
  assert.match(picks[0].reason, /From the Vault/)
  assert.ok(!picks.some((p) => p.items[0].id === 'tamil'), 'a vault title still respects the language filter')
})

const reasonOf = (o) => pick({ items: [item('x', o)] }, store(), { time: 'any', moods: [], who: 'spicy' }, seq(0.9)).picks[0].reason

test('hidden gem label: the catalogue says hidden and 3 threads agree', () => {
  assert.equal(reasonOf({ hidden: true, gem: 0.1, threads: 3 }), 'A hidden gem: recommended in 3 threads, but not widely seen.')
  assert.doesNotMatch(reasonOf({ hidden: true, gem: 0.9, threads: 2 }), /hidden gem/)
})

test('hidden gem label: never from an older catalogue without the hidden field', () => {
  assert.equal(reasonOf({ gem: 0.9, threads: 5 }), 'Recommended in 5 separate threads.')
})

test('certificates read as ages', () => {
  assert.equal(certAge('U'), 0)
  assert.equal(certAge('U/A 7+'), 7)
  assert.equal(certAge('UA 13+'), 13)
  assert.equal(certAge('UA'), 13)
  assert.equal(certAge('UA 16+'), 16)
  assert.equal(certAge('A'), 18)
  assert.equal(certAge('TV-MA'), 18)
  assert.equal(certAge(''), null)
  assert.equal(certAge('weird'), null)
})

// Can this one title be picked at this level?
const can = (o, who, familySafe = false) => {
  const s = store()
  s.settings.familySafe = familySafe
  return pick({ items: [item('x', o)] }, s, { time: 'any', moods: [], who }, seq(0.9)).picks.length > 0
}

test('four spice levels, mildest first', () => {
  assert.deepEqual(
    LEVELS.map((l) => [l.id, l.label, l.emoji, l.meaning]),
    [
      ['sweet', 'Sweet', '🍯', 'Friendship, family, feel-good'],
      ['tangy', 'Tangy', '🍋', 'Crushes, first love, light drama'],
      ['masaledar', 'Masaledar', '🌶️', 'Darker themes, tension, kissing at most'],
      ['spicy', 'Spicy', '🔥', 'Adult themes and scenes'],
    ],
  )
})

// ADR 0001 with Amendments A, B, C and E: the mildest level each title shows at.
// Every item says `safe: true`, as an old cached catalogue would, so a
// rejection here is the picker's own. The Sweet cases match the fetcher's
// TestFamilySafe.
const tv = (o) => ({ kind: 'tv', epMin: 30, ...o })
const yt = (o) => ({ kind: 'youtube', providers: ['youtube'], genres: undefined, ...o })
const tiered = (tier) => Object.keys(AGE_TIERS).find((id) => AGE_TIERS[id] === tier)
for (const [name, o, level] of [
  ['U', { cert: 'U' }, 'sweet'],
  ['U/A 7+', { cert: 'U/A 7+' }, 'sweet'],
  ['U/A 13+', { cert: 'U/A 13+' }, 'tangy'],
  ['UA with a trailing space', { cert: 'UA ' }, 'tangy'],
  ['U/A 16+', { cert: 'U/A 16+' }, 'masaledar'],
  ['A', { cert: 'A' }, 'spicy'],
  ['US G', { certUS: 'G' }, 'sweet'],
  ['US PG', { certUS: 'PG' }, 'sweet'],
  ['US TV-Y', tv({ certUS: 'TV-Y' }), 'sweet'],
  ['US TV-G', tv({ certUS: 'TV-G' }), 'sweet'],
  ['US TV-PG', tv({ certUS: 'TV-PG' }), 'sweet'],
  ['US PG-13', { certUS: 'PG-13' }, 'tangy'],
  ['US TV-14', tv({ certUS: 'TV-14' }), 'tangy'],
  ['US R', { certUS: 'R' }, 'spicy'],
  ['US NC-17', { certUS: 'NC-17' }, 'spicy'],
  ['US TV-MA', tv({ certUS: 'TV-MA' }), 'spicy'],
  ['Afsos-like: tv, no cert, unlisted, a bit dark', tv({ genres: ['Drama', 'Comedy'], aspects: { dark: 0.13 } }), 'spicy'],
  ['U tv crime', tv({ cert: 'U', genres: ['Crime'] }), 'spicy'],
  ['U tv war & politics', tv({ cert: 'U', genres: ['War & Politics'] }), 'spicy'],
  ['U tv mystery for kids', tv({ cert: 'U', genres: ['Mystery', 'Kids'] }), 'sweet'],
  ['U tv comedy, no US rating, unlisted', tv({ cert: 'U' }), 'spicy'],
  ['U tv comedy, unknown US rating', tv({ cert: 'U', certUS: 'NR' }), 'spicy'],
  ['U tv comedy, tier all', tv({ id: tiered('all'), cert: 'U' }), 'sweet'],
  ['U tv comedy, tier 13', tv({ id: tiered('13'), cert: 'U' }), 'tangy'],
  ['U tv comedy, TV-PG in the US', tv({ cert: 'U', certUS: 'TV-PG' }), 'sweet'],
  ['U/A 7+ tv comedy, unlisted', tv({ cert: 'U/A 7+' }), 'spicy'],
  ['U/A 13+ tv comedy, unlisted', tv({ cert: 'U/A 13+' }), 'tangy'],
  ['U tv for kids, unlisted', tv({ cert: 'U', genres: ['Kids'] }), 'sweet'],
  ['U tv for kids, tier 13', tv({ id: tiered('13'), cert: 'U', genres: ['Kids'] }), 'tangy'],
  ['U tv crime, TV-PG in the US, tier 16', tv({ id: tiered('16'), cert: 'U', certUS: 'TV-PG', genres: ['Crime'] }), 'masaledar'],
  ['U film, tier 13', { id: tiered('13'), cert: 'U' }, 'tangy'],
  ['U film, PG in the US, tier 18', { id: tiered('18'), cert: 'U', certUS: 'PG' }, 'spicy'],
  ['U film, R in the US, tier 13', { id: tiered('13'), cert: 'U', certUS: 'R' }, 'spicy'],
  ['U film, PG-13 in the US, tier all', { id: tiered('all'), cert: 'U', certUS: 'PG-13' }, 'tangy'],
  ['U/A 16+ film, tier all', { id: tiered('all'), cert: 'U/A 16+' }, 'masaledar'],
  ['U film crime', { cert: 'U', genres: ['Crime'] }, 'tangy'],
  ['U film crime for families', { cert: 'U', genres: ['Crime', 'Family'] }, 'sweet'],
  ['unrated and unlisted, even a family film', { genres: ['Family'] }, 'spicy'],
  ['unrated and unlisted, no genres', { genres: undefined }, 'spicy'],
  ['unrated, tier all', tv({ id: tiered('all') }), 'sweet'],
  ['unknown cert, tier all', { id: tiered('all'), cert: 'NR' }, 'sweet'],
  ['unrated, tier 13', { id: tiered('13') }, 'tangy'],
  ['unrated, tier 16', { id: tiered('16') }, 'masaledar'],
  ['unrated, tier 18', { id: tiered('18') }, 'spicy'],
  ['A film, tier all', { id: tiered('all'), cert: 'A' }, 'spicy'],
  ['tier all but risky', { id: tiered('all'), genres: ['Thriller'] }, 'tangy'],
  ['tier all but a bit dark', { id: tiered('all'), aspects: { dark: 0.13 } }, 'tangy'],
  ['U in India, TV-14 in the US', tv({ cert: 'U', certUS: 'TV-14' }), 'tangy'],
  ['U in India, TV-MA in the US', tv({ cert: 'U', certUS: 'TV-MA' }), 'spicy'],
  ['U but a bit dark', { cert: 'U', aspects: { dark: 0.1 } }, 'tangy'],
  ['U but not for kids', { cert: 'U', aspects: { notkids: 0.1 } }, 'spicy'],
  ['U/A 16+ but not for kids', { cert: 'U/A 16+', aspects: { notkids: 0.1 } }, 'spicy'],
  ['blocked id', tv({ id: 'tmdb:tv:39340', cert: 'U' }), 'spicy'],
  ['youtube, family talk but not curated', yt({ channel: 'Giant Pictures', aspects: { family: 0.3 } }), 'spicy'],
  ['youtube, curated', yt({ channel: 'Dude Perfect' }), 'sweet'],
]) {
  test(`spice level: ${name} is ${level}`, () => {
    assert.equal(levelOf(item('x', o)), level)
    // Cumulative: its own level and every hotter one, none milder.
    const from = LEVELS.findIndex((l) => l.id === level)
    assert.deepEqual(LEVELS.map((l) => can(o, l.id)), LEVELS.map((_, i) => i >= from))
    // "Family-safe only" in Setup is the Sweet rule, whatever level is chosen.
    assert.deepEqual(LEVELS.map((l) => can(o, l.id, true)), LEVELS.map(() => level === 'sweet'))
  })
}

test('the catalogue saying unsafe keeps a title out of Sweet and the lock', () => {
  const o = { cert: 'U', safe: false }
  assert.equal(can(o, 'sweet'), false)
  assert.equal(can(o, 'spicy', true), false)
  assert.equal(can(o, 'tangy'), true)
})

test('a disallowed series is not offered as "continue"', () => {
  const history = [{ id: 'show', status: 'picked', feedback: 'liked', at: Date.now(), ep: { from: 1, to: 2 } }]
  const continues = (o, who, familySafe = false) => {
    const s = store({ history })
    s.settings.familySafe = familySafe
    const cat = { items: [item('show', { kind: 'tv', epMin: 22, ...o })] }
    return pick(cat, s, { time: '45', moods: [], who }, seq(0.9)).picks.some((p) => p.kind === 'continue')
  }
  const kohrra = { cert: 'U/A 16+', genres: ['Crime', 'Drama'] }
  assert.equal(continues(kohrra, 'sweet'), false)
  assert.equal(continues(kohrra, 'tangy'), false)
  assert.equal(continues(kohrra, 'masaledar'), true)
  assert.equal(continues(kohrra, 'spicy'), true)
  assert.equal(continues(kohrra, 'spicy', true), false, '"Family-safe only" holds for continuing too')
  assert.equal(continues({ cert: 'U', certUS: 'TV-PG' }, 'sweet'), true)
  assert.equal(continues({ cert: 'U' }, 'masaledar'), false, 'an Indian U alone does not clear a show')
})

test('other languages are allowed, but yours win a tie', () => {
  const cat = { items: [item('korean', { lang: 'ko', genres: ['Drama'] }), item('hindi', { genres: ['Comedy'] })] }
  const { picks } = pick(cat, store(), { time: '45', moods: [], who: 'spicy' }, seq(0.9))
  assert.deepEqual(picks.map((p) => p.items[0].id), ['hindi', 'korean'])
})

test('a standout subtitled title beats an average one in your language', () => {
  const cat = { items: [item('parasite', { lang: 'ko', q: 0.9, gem: 0.9, genres: ['Thriller'] }), item('hindi', { genres: ['Comedy'] })] }
  const { picks } = pick(cat, store(), { time: '45', moods: [], who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].items[0].id, 'parasite')
})

test('turning other languages off brings back the strict filter', () => {
  const cat = { items: [item('parasite', { lang: 'ko', q: 0.9 }), item('hindi')] }
  const s = store()
  s.settings.otherLanguages = false
  const { picks } = pick(cat, s, { time: '45', moods: [], who: 'spicy' }, seq(0.9))
  assert.deepEqual(picks.map((p) => p.items[0].id), ['hindi'])
})

test('the Anime mood finds anime even though Japanese is not one of your languages', () => {
  const cat = { items: [
    item('deathnote', { lang: 'ja', moods: { anime: 1 }, genres: ['Animation'] }),
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((id) => item(id, { moods: { funny: 0.8 } })),
  ] }
  const { picks } = pick(cat, store(), { time: '45', moods: ['anime'], who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].items[0].id, 'deathnote')
})

test('three different picks, best first', () => {
  const cat = { items: [
    item('a', { q: 0.9, sim: ['b'] }),
    item('b', { q: 0.88, sim: ['a'] }),
    item('c', { q: 0.6, genres: ['Documentary'], moods: { feelgood: 0.3 } }),
    item('d', { q: 0.2 }),
  ] }
  const { picks } = pick(cat, store(), { time: '45', mood: 'feelgood', who: 'spicy' }, seq(0.9))
  assert.equal(picks.length, 3)
  assert.equal(picks[0].items[0].id, 'a')
  assert.equal(picks[1].items[0].id, 'c', 'MMR should prefer the different title over the near-duplicate')
})

test('several moods mean any of them, not all of them', () => {
  const cat = { items: [
    ...['f1', 'f2', 'f3'].map((id) => item(id, { moods: { funny: 0.8 }, genres: [id] })),
    ...['t1', 't2', 't3'].map((id) => item(id, { moods: { thriller: 0.8 }, genres: [id] })),
    ...['d1', 'd2', 'd3'].map((id) => item(id, { moods: { docu: 0.9 }, q: 0.95, genres: [id] })),
  ] }
  const { picks, moodMatched } = pick(cat, store(), { time: '45', moods: ['funny', 'thriller'], who: 'spicy' }, seq(0.9))
  assert.equal(picks.length, 3)
  assert.ok(moodMatched)
  const ids = picks.map((p) => p.items[0].id)
  assert.ok(ids.every((id) => /^[ft]/.test(id)), `only funny or thriller titles, got ${ids}`)
  assert.ok(ids.some((id) => id[0] === 'f') && ids.some((id) => id[0] === 't'), `both moods represented, got ${ids}`)
})

test('no moods selected means any mood', () => {
  const cat = { items: [item('a', { moods: {} }), item('b', { moods: { docu: 0.9 } })] }
  const { picks } = pick(cat, store(), { time: '45', moods: [], who: 'spicy' }, seq(0.9))
  assert.equal(picks.length, 2)
})

test('Any length lets in long films, short videos and series alike, ranked on content', () => {
  const cat = { items: [
    item('epic', { runtime: 170, q: 0.9 }),
    item('show', { kind: 'tv', epMin: 55, q: 0.6, genres: ['Drama'] }),
    item('clip', { kind: 'youtube', providers: ['youtube'], runtime: 12, q: 0.5, lang: '', genres: ['Comedy'] }),
  ] }
  const { picks } = pick(cat, store(), { time: 'any', moods: [], who: 'spicy' }, seq(0.9))
  assert.equal(picks.length, 3)
  assert.equal(picks[0].items[0].id, 'epic')
  const show = picks.find((p) => p.items[0].id === 'show')
  assert.equal(show.episodes, 1)
  assert.ok(picks.every((p) => p.kind !== 'combo'))
})

test('two short videos are combined to fill the time', () => {
  const v = (id, m) => item(id, { kind: 'youtube', providers: ['youtube'], runtime: m, moods: { standup: 0.9 }, lang: '' })
  const cat = { items: [v('y1', 20), v('y2', 22), v('y3', 18)] }
  const { picks } = pick(cat, store(), { time: '45', mood: 'standup', who: 'spicy' }, seq(0.9))
  assert.ok(picks.some((p) => p.kind === 'combo' && p.minutes >= 30 && p.minutes <= 52))
})

test('liked titles pull similar ones up', () => {
  const cat = { items: [
    item('liked', { sim: ['twin'] }),
    item('twin', { q: 0.4, sim: ['liked'] }),
    item('other', { q: 0.5 }),
  ] }
  const s = store({ history: [{ id: 'liked', status: 'picked', feedback: 'liked', at: Date.now() }] })
  const { picks } = pick(cat, s, { time: '45', mood: null, who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].items[0].id, 'twin')
  assert.match(picks[0].reason, /which you liked/)
})

test('a seen title rated "loved" pulls similar ones up', () => {
  const cat = { items: [
    item('watched', { sim: ['twin'] }),
    item('twin', { q: 0.4, sim: ['watched'] }),
    item('other', { q: 0.5 }),
  ] }
  const s = store({ seen: ['watched'], seenRatings: { watched: 'liked' } })
  const { picks } = pick(cat, s, { time: '45', mood: null, who: 'spicy' }, seq(0.9))
  assert.ok(!picks.some((p) => p.items[0].id === 'watched'))
  assert.equal(picks[0].items[0].id, 'twin')
  assert.match(picks[0].reason, /Close to watched/)
})

test('a seen title rated "ok" only hides it', () => {
  const cat = { items: [
    item('watched', { sim: ['twin'] }),
    item('twin', { q: 0.4, sim: ['watched'] }),
    item('other', { q: 0.5 }),
  ] }
  const ask = { time: '45', mood: null, who: 'spicy' }
  const plain = pick(cat, store({ seen: ['watched'] }), ask, seq(0.9)).picks
  const ok = pick(cat, store({ seen: ['watched'], seenRatings: { watched: 'ok' } }), ask, seq(0.9)).picks
  assert.deepEqual(ok.map((p) => [p.key, p.score]), plain.map((p) => [p.key, p.score]))
})

test('watchlisted titles are not picked but nudge similar ones up', () => {
  const cat = { items: [
    item('saved', { sim: ['twin'] }),
    item('twin', { q: 0.4, sim: ['saved'] }),
    item('other', { q: 0.5 }),
  ] }
  const ask = { time: '45', mood: null, who: 'spicy' }
  const { picks } = pick(cat, store({ watchlist: [{ id: 'saved', at: 1 }] }), ask, seq(0.9))
  assert.ok(!picks.some((p) => p.items[0].id === 'saved'))
  const twin = picks.find((p) => p.items[0].id === 'twin')
  assert.equal(picks[0], twin)
  assert.match(twin.reason, /Close to saved, which you saved/)
  // Weaker than actually loving it.
  const loved = pick(cat, store({ seen: ['saved'], seenRatings: { saved: 'liked' } }), ask, seq(0.9)).picks
  assert.ok(twin.factors.p < loved.find((p) => p.items[0].id === 'twin').factors.p)
})

test('kept picks stay put and the free slot gets a new title', () => {
  const cat = { items: ['a', 'b', 'c', 'd', 'e'].map((id, i) => item(id, { q: 0.9 - i * 0.1, genres: [id] })) }
  const ask = { time: '45', mood: null, who: 'spicy' }
  const first = pick(cat, store(), ask, seq(0.9)).picks
  assert.equal(first.length, 3)
  const shown = first.map((p) => p.key)
  // The family has seen the middle one; the other two are kept.
  const keep = [first[0], first[2]]
  const { picks } = pick(cat, store({ seen: shown }), ask, seq(0.9), keep)
  assert.equal(picks.length, 3)
  assert.equal(picks[0], first[0])
  assert.equal(picks[1], first[2])
  assert.ok(!shown.includes(picks[2].key), 'the replacement should be something not shown yet')
})

test('continue a liked series with the next episodes', () => {
  const cat = { items: [item('show', { kind: 'tv', epMin: 22 }), item('x')] }
  const s = store({ history: [{ id: 'show', status: 'picked', feedback: 'liked', at: Date.now(), ep: { from: 1, to: 2 } }] })
  const { picks } = pick(cat, s, { time: '45', mood: null, who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].kind, 'continue')
  assert.equal(picks[0].epFrom, 3)
})

test('with Any length, continuing a series means the next single episode', () => {
  const cat = { items: [item('show', { kind: 'tv', epMin: 22 }), item('x')] }
  const s = store({ history: [{ id: 'show', status: 'picked', feedback: 'liked', at: Date.now(), ep: { from: 1, to: 2 } }] })
  const { picks } = pick(cat, s, { time: 'any', moods: [], who: 'spicy' }, seq(0.9))
  assert.equal(picks[0].kind, 'continue')
  assert.equal(picks[0].epFrom, 3)
  assert.match(picks[0].reason, /episode 3\./)
})

test('weights move toward what a liked pick was good at', () => {
  const w = updateWeights(DEFAULT_WEIGHTS, { q: 0.2, r: 0.2, p: 1, g: 0.2, f: 0.2 }, 'liked')
  assert.ok(w.p > DEFAULT_WEIGHTS.p)
  const sum = Object.values(w).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(sum - 1) < 0.01)
})

const ids = (picks) => picks.flatMap((p) => p.items.map((i) => i.id))
const channels = (picks) => picks.flatMap((p) => p.items.map((i) => i.channel))
const video = (id, channel, o) => item(id, yt({ channel, genres: [id], ...o }))
const ask45 = { time: '45', moods: [], who: 'spicy' }
// The last slot takes the best title, or explores (first number under 0.35)
// and lands somewhere different in the ranking.
const RNGS = [[0.9], [0, 0], [0, 0.3], [0, 0.6], [0, 0.99]]

test('one pick per channel: two strong videos from one channel, only one is picked', () => {
  const cat = { items: [
    video('a1', 'A', { q: 0.9 }), video('a2', 'A', { q: 0.88 }), video('a3', 'A', { q: 0.86 }),
    ...['b', 'c', 'd', 'e', 'f', 'g'].map((id) => video(id, id, { q: 0.3 })),
  ] }
  for (const r of RNGS) {
    const { picks } = pick(cat, store(), ask45, seq(...r))
    assert.equal(picks.length, 3)
    assert.equal(picks[0].key, 'a1')
    assert.equal(new Set(channels(picks)).size, 3, `rng ${r}: ${ids(picks)}`)
  }
})

test('one pick per channel: fewer picks rather than a repeat', () => {
  const cat = { items: [video('a1', 'A', { q: 0.9 }), video('a2', 'A'), video('b', 'B')] }
  assert.deepEqual(ids(pick(cat, store(), ask45, seq(0.9)).picks), ['a1', 'b'])
})

test('a combo never pairs the same channel', () => {
  const cat = { items: [video('a1', 'A', { runtime: 20 }), video('a2', 'A', { runtime: 22 })] }
  assert.deepEqual(pick(cat, store(), ask45, seq(0.9)).picks, [])
  cat.items.push(video('b1', 'B', { runtime: 18, q: 0.1 }))
  const { picks } = pick(cat, store(), ask45, seq(0.9))
  assert.equal(picks.length, 1)
  assert.deepEqual(channels(picks).sort(), ['A', 'B'])
})

test('a channel with many short videos does not crowd out combos with other channels', () => {
  const cat = { items: [
    ...Array.from({ length: 14 }, (_, i) => video(`a${i}`, 'A', { runtime: 20, q: 0.9 })),
    video('b1', 'B', { runtime: 20, q: 0.1 }),
  ] }
  assert.deepEqual(channels(pick(cat, store(), ask45, seq(0.9)).picks).sort(), ['A', 'B'])
})

test('a lower-ranked combo fills the slot when the better ones would repeat a channel', () => {
  const cat = { items: [
    video('long', 'A', { q: 1, runtime: 45 }),
    video('a1', 'A', { runtime: 20, q: 0.9 }), video('a2', 'A', { runtime: 20, q: 0.9 }),
    video('b1', 'B', { runtime: 20, q: 0.2 }), video('c1', 'C', { runtime: 20, q: 0.2 }),
  ] }
  assert.deepEqual(ids(pick(cat, store(), ask45, seq(0.9)).picks).sort(), ['b1', 'c1', 'long'])
})

test('replacing one card: the channels of the kept picks are not repeated', () => {
  const cat = { items: [
    video('a1', 'A', { runtime: 20 }), video('b1', 'B', { runtime: 20 }), video('c1', 'C'),
    video('a2', 'A', { q: 0.95 }), video('b2', 'B', { q: 0.95 }), video('c2', 'C', { q: 0.95 }), video('d1', 'D', { q: 0.1 }),
  ] }
  const [a1, b1, c1] = cat.items
  const keep = [{ key: 'combo:a1+b1', kind: 'combo', items: [a1, b1] }, { key: 'c1', kind: 'single', items: [c1] }]
  const { picks } = pick(cat, store({ seen: ['a1', 'b1', 'c1'] }), ask45, seq(0.9), keep)
  assert.deepEqual(picks.slice(0, 2), keep)
  assert.equal(picks[2].key, 'd1')
})

const shownAgo = (id, days, times = 1) => Array.from({ length: times }, () => ({ id, status: 'shown', at: Date.now() - days * 864e5 }))

test('a channel shown in the previous round ranks below an equal video from a fresh channel', () => {
  const cat = { items: [video('prev', 'A', { providers: ['prime'] }), video('rested', 'A'), video('fresh', 'B')] }
  assert.deepEqual(ids(pick(cat, store(), ask45, seq(0.9)).picks), ['rested', 'fresh'], 'a tie without history')
  assert.deepEqual(ids(pick(cat, store({ history: shownAgo('prev', 1) }), ask45, seq(0.9)).picks), ['fresh', 'rested'])
})

test('channel rest: 0.1 per showing in the last 5 days, at most 0.3, on top of the title penalty', () => {
  const cat = { items: [video('prev', 'A', { providers: ['prime'] }), video('x', 'A')] }
  const score = (history) => pick(cat, store({ history }), ask45, seq(0.9)).picks[0].score
  const drop = (history) => Math.round((score([]) - score(history)) * 1000) / 1000
  assert.equal(drop(shownAgo('prev', 1)), 0.1)
  assert.equal(drop(shownAgo('prev', 1, 2)), 0.2)
  assert.equal(drop(shownAgo('prev', 1, 6)), 0.3)
  assert.equal(drop(shownAgo('prev', 6, 3)), 0)
  assert.equal(drop(shownAgo('x', 1)), 0.18)
  assert.equal(drop(shownAgo('gone-from-catalogue', 1)), 0)
})

test('channel rest counts for both halves of a combo', () => {
  const cat = { items: [
    video('prev', 'A', { providers: ['prime'] }),
    video('a', 'A', { runtime: 20 }), video('b', 'B', { runtime: 20 }),
  ] }
  const score = (history) => pick(cat, store({ history }), ask45, seq(0.9)).picks[0].score
  assert.equal(Math.round((score([]) - score(shownAgo('prev', 1))) * 1000) / 1000, 0.1)
})

test('one pick per channel: off-mood titles fill in when one channel has all the mood matches', () => {
  const cat = { items: [
    ...Array.from({ length: 7 }, (_, i) => video(`a${i}`, 'A', { moods: { sports: 0.9 } })),
    video('b', 'B', { moods: {} }), video('c', 'C', { moods: {} }),
  ] }
  const { picks } = pick(cat, store(), { ...ask45, moods: ['sports'] }, seq(0.9))
  assert.deepEqual(ids(picks), ['a0', 'b', 'c'])
})

const homes = [['hi', 'en'], ['en', 'hi']] // the order chips were tapped changes nothing
const home = (languages, o) => {
  const s = store(o)
  s.settings.languages = languages
  return s
}
const title = (id, lang, q, o) => item(id, { lang, q, genres: [id], ...o })

test('languages are spread: a close title in another home language goes second', () => {
  const cat = { items: [title('e1', 'en', 0.9), title('e2', 'en', 0.8), title('h1', 'hi', 0.6)] }
  for (const l of homes) assert.deepEqual(ids(pick(cat, home(l), ask45, seq(0.9)).picks), ['e1', 'h1', 'e2'])
})

test('languages are not spread in a one-language home', () => {
  const cat = { items: [title('h1', 'hi', 0.9), title('h2', 'hi', 0.6), title('e1', 'en', 0.75)] }
  // e1 scores just under h2 after the subtitle penalty.
  assert.deepEqual(ids(pick(cat, home(['hi']), ask45, seq(0.9)).picks), ['h1', 'h2', 'e1'])
})

// A score gap is 0.3 × the q gap (DEFAULT_WEIGHTS), so 0.2 is a q gap of 0.67.
const askFunny = { ...ask45, moods: ['funny'] }
const funny = (id, lang, q) => title(id, lang, q, { moods: { funny: 0.8 } })
const sitcoms = () => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => funny(`us${n}`, 'en', 0.9))
const localIds = (picks) => ids(picks).filter((id) => id.startsWith('hi'))

test('a Hindi + English home gets at least one Hindi comedy, even when exploring', () => {
  // Just behind the sitcoms, and too far behind for spreading languages alone.
  for (const q of [0.8, 0.4]) {
    const cat = { items: [...sitcoms(), funny('hi1', 'hi', q), funny('hi2', 'hi', q - 0.05)] }
    for (const l of homes) {
      for (const r of RNGS) {
        const { picks } = pick(cat, home(l), askFunny, seq(...r))
        assert.equal(picks.length, 3)
        assert.ok(localIds(picks).includes('hi1'), `q ${q}, home ${l}, rng ${r}: ${ids(picks)}`)
      }
    }
  }
})

test('a local title more than 0.2 below the best is not forced in', () => {
  const locals = (q) => localIds(pick({ items: [...sitcoms(), funny('hi1', 'hi', q)] }, home(['hi', 'en']), askFunny, seq(0.9)).picks)
  assert.deepEqual(locals(0.25), ['hi1'], '0.195 below')
  assert.deepEqual(locals(0.2), [], '0.21 below')
})

test('an English-only home is not given a local pick, and still explores', () => {
  // 0.155 below the best, subtitle penalty included.
  const cat = { items: [...sitcoms(), funny('hi1', 'hi', 0.65)] }
  assert.deepEqual(localIds(pick(cat, home(['en']), askFunny, seq(0.9)).picks), [])
  const { picks } = pick(cat, home(['en']), askFunny, seq(0, 0))
  assert.deepEqual(localIds(picks), [])
  assert.equal(picks[2].explore, true)
})

test('anime as the only mood is not overridden by a local pick', () => {
  const anime = (id, lang, q) => title(id, lang, q, { moods: { anime: 0.8 } })
  const cat = { items: [...[1, 2, 3, 4, 5, 6].map((n) => anime(`ja${n}`, 'ja', 0.9)), anime('hi1', 'hi', 0.4)] }
  const locals = (moods) => localIds(pick(cat, home(['hi', 'en']), { ...ask45, moods }, seq(0.9)).picks)
  assert.deepEqual(locals(['anime']), [])
  assert.deepEqual(locals(['anime', 'funny']), ['hi1'], 'only when it is the only mood')
})

test('replacing one card: a local pick comes in only if none of the kept ones is local', () => {
  const cat = { items: [...sitcoms(), funny('hi1', 'hi', 0.4), funny('hi2', 'hi', 0.4)] }
  const card = (id) => ({ key: id, kind: 'single', items: [cat.items.find((i) => i.id === id)] })
  const replace = (kept, r) => {
    const s = home(['hi', 'en'], { seen: [...kept, 'us3'] })
    return ids(pick(cat, s, askFunny, seq(...r), kept.map(card)).picks)
  }
  for (const r of RNGS) assert.equal(replace(['us1', 'us2'], r)[2], 'hi1', `rng ${r}`)
  assert.equal(replace(['us1', 'hi1'], [0.9])[2], 'us2')
})

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
const upload = (id, o) => item(id, { kind: 'youtube', providers: ['youtube'], channel: id, lang: 'hi', ...o })

test('a video is new for two weeks, and never without a date', () => {
  assert.equal(isFresh({ published: daysAgo(3) }), true)
  assert.equal(isFresh({ published: daysAgo(20) }), false)
  assert.equal(isFresh({ year: 2026 }), false)
  assert.equal(daysOld({}), null)
})

test('one of the three picks is a new video when a decent one exists', () => {
  const old = [1, 2, 3, 4, 5, 6].map((n) => upload(`old${n}`, { q: 0.8, published: daysAgo(120) }))
  const ask = { time: 'any', moods: [], who: 'spicy' }
  const fresh = (...items) => pick({ items: [...old, ...items] }, store(), ask, seq(0.9)).picks.filter((p) => isFresh(p.items[0]))
  const got = fresh(upload('new1', { q: 0.4, published: daysAgo(3) }), upload('new2', { q: 0.4, published: daysAgo(5) }))
  assert.equal(got.length, 1)
  assert.match(got[0].reason, /^New from new1/)
  // Far worse than the rest: being new isn't enough.
  assert.equal(fresh(upload('bad', { q: 0, gem: 0, published: daysAgo(1) })).length, 0)
})
