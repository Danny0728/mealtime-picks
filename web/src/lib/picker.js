// The on-device half of the engine: filter the weekly catalog to what this
// household can watch right now, score it with the weights the family's
// feedback has tuned, and choose 3 picks that differ from each other.

import ageTiers from './age_tiers.json' with { type: 'json' }
import { LEVELS, levelId } from './levels.js'

export const TIMES = [
  { id: '20', label: '20 min', lo: 12, hi: 25, target: 20 },
  { id: '30', label: '30 min', lo: 20, hi: 36, target: 30 },
  { id: '45', label: '45 min', lo: 30, hi: 52, target: 45 },
  { id: '60', label: '1 hr+', lo: 45, hi: 140, target: 75 },
  // No time limit: length neither helps nor hurts, the content decides.
  { id: 'any', label: 'Any', any: true },
]

export const MOODS = [
  { id: 'funny', label: 'Funny' },
  { id: 'feelgood', label: 'Feel-good' },
  { id: 'docu', label: 'Documentary' },
  { id: 'thriller', label: 'Thriller' },
  { id: 'standup', label: 'Stand-up' },
  { id: 'sports', label: 'Sports' },
  { id: 'anime', label: 'Anime' },
]

export { LEVELS, levelId }

// A certificate's minimum age: CBFC (U, U/A 7+, U/A 13+, U/A 16+, A) plus
// the common US ones TMDB sometimes has. Null when there isn't one we know.
export function certAge(cert) {
  const c = String(cert ?? '').toUpperCase().replace(/[\s/]/g, '')
  if (!c) return null
  if (c === 'U' || c === 'G' || c === 'TV-Y' || c === 'TV-G') return 0
  if (c === 'UA7+' || c === 'PG' || c === 'TV-Y7' || c === 'TV-PG') return 7
  if (c === 'UA' || c === 'UA13+' || c === 'PG-13' || c === 'TV-14') return 13
  if (c === 'UA16+') return 16
  if (c === 'A' || c === 'S' || c === '18+' || c === 'R' || c === 'NC-17' || c === 'TV-MA') return 18
  return null
}

// Copies of `unsafeIds` and the familySafe curated channels in
// fetcher/config.json, and of the tiers in fetcher/age_tiers.json
// (age_tiers.json here), which the catalogue doesn't carry. catalog.test.js
// fails when they drift apart.
export const AGE_TIERS = ageTiers // id -> 'all' | '13' | '16' | '18'
export const UNSAFE_IDS = new Set(['tmdb:tv:39340']) // 2 Broke Girls, "U" on TMDB
export const SAFE_CHANNELS = new Set(['Dude Perfect'])

const RISKY_GENRES = new Set(['Crime', 'Thriller', 'Horror', 'War', 'War & Politics', 'Mystery'])
// Animation alone is not here: plenty of anime is for adults.
const KID_GENRES = new Set(['Family', 'Kids'])
const hasGenre = (item, set) => (item.genres ?? []).some((g) => set.has(g))

// The strictest age known from the Indian and US certificates, or null.
function strictestAge(item) {
  const ages = [certAge(item.cert), certAge(item.certUS)].filter((a) => a !== null)
  return ages.length ? Math.max(...ages) : null
}

// Ages of the reviewed tiers. A title nobody has reviewed counts as 18.
const TIER_AGES = { all: 0, 13: 13, 16: 16, 18: 18 }

// The age that counts (ADR 0001, Amendments C and E). The same rule as effectiveAge in
// fetcher/internal/pipeline/catalog.go; change both together.
function effectiveAge(item) {
  const age = strictestAge(item)
  const ratedUS = certAge(item.certUS) !== null
  const tier = TIER_AGES[AGE_TIERS[item.id]]
  // TMDB's Indian "U" on TV is unreliable (The Handmaid's Tale has one), so a
  // mild certificate needs a US rating or a kids genre to back it up, and on a
  // risky show it never counts.
  const unproven = item.kind === 'tv' && age <= 7 && !hasGenre(item, KID_GENRES) && (!ratedUS || hasGenre(item, RISKY_GENRES))
  if (age === null || unproven) return tier ?? 18
  // A tier can raise a certificate, Indian or US, never lower it.
  return Math.max(age, tier ?? 0)
}

// Spicy only, whatever the age says.
const notForKids = (item) => UNSAFE_IDS.has(item.id) || (item.aspects?.notkids ?? 0) >= 0.1
// YouTube has no certificates or tiers: only the curated channels are for kids.
const ageFor = (item) => (item.kind !== 'youtube' ? effectiveAge(item) : SAFE_CHANNELS.has(item.channel) ? 0 : 18)

// The Sweet rule (ADR 0001, Amendments A, C and E), also what "Family-safe only"
// applies. The same rule as familySafe in
// fetcher/internal/pipeline/catalog.go; change both together. It is applied
// again here because a phone can hold an old catalogue: its `safe: false`
// counts, its `safe: true` isn't enough.
function isSafe(item) {
  if (!item.safe || notForKids(item) || (item.aspects?.dark ?? 0) >= 0.1) return false
  if (hasGenre(item, RISKY_GENRES) && !hasGenre(item, KID_GENRES)) return false
  return ageFor(item) <= 7
}

// The mildest spice level that shows this title (ADR 0001, Amendment B).
export function levelOf(item) {
  if (isSafe(item)) return 'sweet'
  if (notForKids(item)) return 'spicy'
  const age = ageFor(item)
  return age <= 13 ? 'tangy' : age <= 16 ? 'masaledar' : 'spicy'
}

const heat = (id) => LEVELS.findIndex((l) => l.id === id)

// Setup's "Family-safe only" is a parent lock: Sweet, whatever was chosen.
export const levelFor = (settings, who) => (settings.familySafe ? 'sweet' : levelId(who))

// Levels are cumulative: each one shows everything up to its heat.
const suitsLevel = (item, settings, who) => heat(levelOf(item)) <= heat(levelFor(settings, who))

export const DEFAULT_WEIGHTS = { q: 0.3, r: 0.25, p: 0.2, g: 0.15, f: 0.1 }

const FACTORS = ['q', 'r', 'p', 'g', 'f']

// The moods asked for; older saved asks carry a single `mood`.
export function moodsOf(ask) {
  if (Array.isArray(ask?.moods)) return ask.moods
  return ask?.mood ? [ask.mood] : []
}

export function timeById(id) {
  return TIMES.find((t) => t.id === id) ?? TIMES[2]
}

// How well an item fills the slot. Series return how many episodes fit.
export function fit(item, slot) {
  if (slot.any) {
    // Series start with one episode; films and videos fit whatever their length.
    if (item.kind === 'tv') return { score: 1, episodes: 1, minutes: item.epMin || null }
    return { score: 1, minutes: item.runtime || null }
  }
  if (item.kind === 'tv') {
    const ep = item.epMin || 30
    const n = Math.max(0, Math.floor((slot.target + 5) / ep))
    if (n < 1 || ep > slot.hi) return { score: 0 }
    const used = Math.min(n * ep, slot.hi)
    return { score: 1 - Math.abs(slot.target - used) / slot.target * 0.6, episodes: Math.min(n, 4), minutes: Math.min(n, 4) * ep }
  }
  const m = item.runtime || 0
  if (!m || m > slot.hi) return { score: 0 }
  if (m < slot.lo) return { score: 0.35, minutes: m, short: true }
  return { score: 1 - Math.abs(slot.target - m) / (slot.hi - slot.lo + 10), minutes: m }
}

function historySets(store) {
  const taken = new Set(store.seen ?? [])
  const liked = []
  const disliked = []
  const recentShown = new Map()
  const now = Date.now()
  for (const h of store.history ?? []) {
    if (h.status === 'picked' || h.feedback) taken.add(h.id)
    if (h.feedback === 'liked') liked.push(h.id)
    if (h.feedback === 'disliked' || h.feedback === 'unfinished') disliked.push(h.id)
    if (h.status === 'shown' && now - h.at < 5 * 864e5) recentShown.set(h.id, (recentShown.get(h.id) ?? 0) + 1)
  }
  for (const s of store.saved ?? []) for (const id of s.ids ?? []) liked.push(id)
  // "How was it?" on titles watched elsewhere: taste only, they never tune the weights.
  for (const [id, r] of Object.entries(store.seenRatings ?? {})) {
    if (r === 'liked') liked.push(id)
    if (r === 'disliked') disliked.push(id)
  }
  // Watchlisted: not tonight, but it sounded good, so a gentler pull than a like.
  const saved = []
  for (const w of store.watchlist ?? []) {
    taken.add(w.id)
    saved.push(w.id)
  }
  return { taken, liked, disliked, saved, recentShown }
}

// Similarity from the weekly neighbour lists: rank 0 ≈ 1, rank 11 ≈ 0.1.
export function simScore(a, b) {
  if (!a || !b) return 0
  const i = (a.sim ?? []).indexOf(b.id)
  const j = (b.sim ?? []).indexOf(a.id)
  const r = Math.min(i < 0 ? 99 : i, j < 0 ? 99 : j)
  return r === 99 ? 0 : 1 - r / 13
}

function genreOverlap(a, b) {
  if (!a.genres?.length || !b.genres?.length) return 0
  const s = new Set(a.genres)
  return b.genres.filter((g) => s.has(g)).length / Math.max(a.genres.length, b.genres.length)
}

// Not in the household's languages: watchable with subtitles, ranked lower.
export function isSubtitled(item, settings) {
  return Boolean(item.lang) && !settings.languages.includes(item.lang)
}

// A subtitled title has to be clearly better to beat one in your language:
// about what a big jump in community love and hidden-gem score is worth.
const SUBTITLE_PENALTY = 0.08

// A Vault title is a little more likely to come up, still behind a clearly better pick.
const VAULT_BOOST = 0.06

// A YouTube video counts as new for two weeks after its upload. One of the three
// picks is new, unless the best new one scores further than FRESH_MARGIN below
// the best title available.
const FRESH_DAYS = 14
const FRESH_MARGIN = 0.25

// Whole days since a video was uploaded, or null when the date isn't known.
export function daysOld(item, now = Date.now()) {
  const at = Date.parse(item.published ?? '')
  return Number.isNaN(at) ? null : Math.max(0, Math.floor((now - at) / 864e5))
}

export function isFresh(item) {
  const d = daysOld(item)
  return d !== null && d <= FRESH_DAYS
}

function allowed(item, settings, who) {
  const platforms = new Set(settings.platforms)
  if (!item.providers.some((p) => platforms.has(p))) return false
  if (settings.otherLanguages === false && isSubtitled(item, settings)) return false
  return suitsLevel(item, settings, who)
}

/**
 * pick returns up to 3 suggestions.
 * @param {object} catalog  catalog.json
 * @param {object} store    local store (settings, history, seen, saved, weights)
 * @param {{time:string, moods:string[], who:string}} ask  several moods mean any of them
 * @param {() => number} rng injectable randomness for tests
 * @param {object[]} keep  picks already on screen to keep; only the free slots are filled
 */
export function pick(catalog, store, ask, rng = Math.random, keep = null) {
  const slot = timeById(ask.time)
  const w = { ...DEFAULT_WEIGHTS, ...(store.weights ?? {}) }
  const { taken, liked, disliked, saved, recentShown } = historySets(store)
  const byId = new Map(catalog.items.map((it) => [it.id, it]))
  const recent = { titles: recentShown, channels: channelCounts(recentShown, byId) }
  const items = (ids) => ids.map((id) => byId.get(id)).filter(Boolean)
  const taste = { liked: items(liked), disliked: items(disliked), saved: items(saved) }
  const vault = new Set(store.vault ?? []) // ids in the owner's Vault (not saved in the store)

  const moods = moodsOf(ask)
  const candidates = []
  const shortVideos = []
  for (const item of catalog.items) {
    if (taken.has(item.id) || !allowed(item, store.settings, ask.who)) continue
    // Any of the chosen moods: an item is as relevant as its best match.
    let rel = moods.length ? 0 : 0.5
    let mood = null
    for (const m of moods) {
      const v = item.moods?.[m] ?? 0
      if (v > rel) {
        rel = v
        mood = m
      }
    }
    const f = fit(item, slot)
    if (item.kind === 'youtube' && f.short && rel >= 0.15) shortVideos.push({ item, rel })
    if (f.score <= 0 || f.short) continue
    const c = scoreOne(item, rel, f, w, taste, recent)
    // Asking for anime is asking for Japanese with subtitles: no penalty then.
    if (isSubtitled(item, store.settings) && mood !== 'anime') c.score -= SUBTITLE_PENALTY
    // The owner's hand-picked must-watch titles get a nudge and say so.
    if (vault.has(item.id)) {
      c.score += VAULT_BOOST
      c.reason = '⭐ From the Vault: hand-picked must-watch.'
    }
    candidates.push({ ...c, mood: moods.length > 1 ? mood : null })
  }

  // Two short videos that together fill the slot (the YouTube "double bill").
  // The best few compete with everything else; the rest are only for a slot
  // that would otherwise stay empty.
  const doubles = combos(shortVideos, slot).map((c) => scoreCombo(c, w, taste, recent, slot))
  candidates.push(...doubles.slice(0, 4))
  const spare = doubles.slice(4)

  // Mood is a filter when there is enough to choose from, a preference otherwise.
  // Each tier is only used when the ones before it have nothing available.
  let tiers = [candidates, spare]
  let moodMatched = true
  if (moods.length) {
    const onMood = (c) => c.factors.r >= 0.2
    const strict = candidates.filter(onMood)
    moodMatched = strict.length >= 3
    if (strict.length >= 6) tiers = [strict, spare.filter(onMood), [...candidates, ...spare].filter((c) => !onMood(c))]
  }
  for (const t of tiers) t.sort((a, b) => b.score - a.score)

  let picks = []
  if (keep) {
    picks = [...keep]
  } else {
    const cont = continuePick(store, byId, slot, ask.who)
    if (cont) picks.push(cont)
  }
  // Asking for only anime is asking for Japanese, so no local title is pushed in.
  const wantLocal = !(moods.length === 1 && moods[0] === 'anime')
  return { picks: diversify(tiers, picks, 3, rng, store.settings.languages, wantLocal), poolSize: tiers[0].length, moodMatched }
}

function personalOf(item, taste) {
  let best = null
  let plus = 0
  let via = 'liked'
  for (const [list, weight, how] of [[taste.liked, 1, 'liked'], [taste.saved, 0.5, 'saved']]) {
    for (const l of list) {
      const s = weight * simScore(item, l)
      if (s > plus) {
        plus = s
        best = l
        via = how
      }
    }
  }
  let minus = 0
  for (const d of taste.disliked) minus = Math.max(minus, simScore(item, d))
  return { value: plus - 0.7 * minus, because: best, via }
}

// How often each channel was shown lately, from the titles that were shown.
function channelCounts(recentShown, byId) {
  const counts = new Map()
  for (const [id, n] of recentShown) {
    const channel = byId.get(id)?.channel
    if (channel) counts.set(channel, (counts.get(channel) ?? 0) + n)
  }
  return counts
}

// Don't keep showing the same skipped title, and rest its channel for a while too.
function shownPenalty(item, recent) {
  return 0.08 * (recent.titles.get(item.id) ?? 0) + Math.min(0.3, 0.1 * (recent.channels.get(item.channel) ?? 0))
}

function scoreOne(item, rel, f, w, taste, recent) {
  const personal = personalOf(item, taste)
  const factors = { q: item.q ?? 0, r: rel, p: personal.value, g: item.gem ?? 0, f: f.score }
  let score = FACTORS.reduce((s, k) => s + w[k] * factors[k], 0)
  score -= shownPenalty(item, recent)
  return {
    key: item.id, kind: item.kind === 'tv' ? 'episodes' : 'single', items: [item],
    minutes: f.minutes, episodes: f.episodes, factors, score,
    reason: reasonFor(item, factors, personal),
  }
}

// Pairs of short videos that fill the slot, best first, never two from one channel.
function combos(shorts, slot) {
  shorts.sort((a, b) => (b.item.q + b.rel) - (a.item.q + a.rel))
  // At most 2 per channel, so one busy channel can't crowd out the others.
  const perChannel = new Map()
  const top = shorts.filter(({ item: { channel } }) => {
    if (!channel) return true
    const n = (perChannel.get(channel) ?? 0) + 1
    perChannel.set(channel, n)
    return n <= 2
  }).slice(0, 12)
  const out = []
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const a = top[i].item
      const b = top[j].item
      if (a.channel && a.channel === b.channel) continue
      const total = a.runtime + b.runtime
      if (total >= slot.lo && total <= slot.hi) out.push({ a: top[i], b: top[j], total })
    }
  }
  out.sort((x, y) => (y.a.rel + y.b.rel + y.a.item.q + y.b.item.q) - (x.a.rel + x.b.rel + x.a.item.q + x.b.item.q))
  return out
}

function scoreCombo(c, w, taste, recent, slot) {
  const pa = personalOf(c.a.item, taste)
  const pb = personalOf(c.b.item, taste)
  const factors = {
    q: (c.a.item.q + c.b.item.q) / 2,
    r: (c.a.rel + c.b.rel) / 2,
    p: Math.max(pa.value, pb.value),
    g: ((c.a.item.gem ?? 0) + (c.b.item.gem ?? 0)) / 2,
    f: 1 - Math.abs(slot.target - c.total) / slot.target * 0.6,
  }
  let score = FACTORS.reduce((s, k) => s + w[k] * factors[k], 0)
  score -= shownPenalty(c.a.item, recent) + shownPenalty(c.b.item, recent)
  return {
    key: `combo:${c.a.item.id}+${c.b.item.id}`, kind: 'combo', items: [c.a.item, c.b.item],
    minutes: c.total, factors, score,
    reason: 'Two short ones back to back that fill your time.',
  }
}

// How much more alike two titles in the same language count as, in a home with
// several languages.
const SAME_LANG_SIM = 0.2

// At least one pick is in a home language other than English, unless the best
// one scores further than this below the best title available.
const LOCAL_MARGIN = 0.2

// MMR (maximal marginal relevance): each next pick trades a little score for
// being different from what's already chosen. The last slot goes to a local
// title if there is none yet, and otherwise sometimes explores. From the second
// slot on, a new video goes in if there is none yet.
function diversify(tiers, chosen, n, rng, languages, wantLocal) {
  const isLocal = (p) => p.items.some((i) => i.lang !== 'en' && languages.includes(i.lang))
  const hasFresh = (p) => p.items.some(isFresh)
  const out = [...chosen]
  const used = new Set()
  const usedChannels = new Set()
  const usedLangs = new Set()
  const use = (p) => {
    for (const i of p.items) {
      used.add(i.id)
      if (i.channel) usedChannels.add(i.channel)
      if (i.lang) usedLangs.add(i.lang)
    }
  }
  out.forEach(use)
  // Never the same title or YouTube channel twice, even if a slot stays empty.
  const free = (c) => !c.items.some((i) => used.has(i.id) || usedChannels.has(i.channel))
  const lambda = 0.7
  while (out.length < n) {
    const explore = out.length === n - 1 && rng() < 0.35
    const avail = tiers.map((t) => t.filter(free)).find((t) => t.length)
    if (!avail) break
    let next = wantLocal && out.length === n - 1 && !out.some(isLocal)
      ? avail.find((c) => isLocal(c) && c.score >= avail[0].score - LOCAL_MARGIN)
      : null
    if (!next && out.length >= n - 2 && !out.some(hasFresh)) {
      next = avail.find((c) => hasFresh(c) && c.score >= avail[0].score - FRESH_MARGIN)
    }
    if (next) {
      // A local or new pick comes before exploring.
    } else if (explore && avail.length > 4) {
      // Weighted random from ranks 3–25: a slightly adventurous pick.
      const slice = avail.slice(3, 25)
      const total = slice.reduce((s, c) => s + Math.max(c.score, 0.01), 0)
      let r = rng() * total
      next = slice.find((c) => (r -= Math.max(c.score, 0.01)) <= 0) ?? slice[0]
      next = { ...next, explore: true, reason: next.reason + ' A bit different from your usual.' }
    } else {
      let best = -Infinity
      for (const c of avail.slice(0, 60)) {
        let maxSim = 0
        for (const p of out) {
          for (const a of c.items) {
            for (const b of p.items) {
              const s = Math.max(simScore(a, b), genreOverlap(a, b) * 0.5 + (a.kind === b.kind ? 0.15 : 0))
              maxSim = Math.max(maxSim, s)
            }
          }
          // With several moods asked for, spread the picks across them.
          if (c.mood && c.mood === p.mood) maxSim = Math.max(maxSim, 0.5)
        }
        if (languages.length > 1 && c.items.some((i) => usedLangs.has(i.lang))) maxSim += SAME_LANG_SIM
        const mmr = lambda * c.score - (1 - lambda) * maxSim
        if (mmr > best) {
          best = mmr
          next = c
        }
      }
    }
    out.push(next)
    use(next)
  }
  return out
}

// A series the family started and liked comes back as "continue" (it is in
// the watched set, which is exactly why it gets its own path).
function continuePick(store, byId, slot, who) {
  const last = [...(store.history ?? [])].reverse().find((h) => h.status === 'picked' && h.ep)
  if (!last || last.feedback === 'disliked' || last.feedback === 'unfinished') return null
  if (Date.now() - last.at > 21 * 864e5) return null
  const item = byId.get(last.id)
  if (!item || item.kind !== 'tv' || !suitsLevel(item, store.settings, who)) return null
  const f = fit(item, slot)
  if (!f.episodes) return null
  const from = last.ep.to + 1
  return {
    key: `continue:${item.id}`, kind: 'continue', items: [item], minutes: f.minutes,
    episodes: f.episodes, epFrom: from, factors: { q: item.q, r: 0, p: 1, g: item.gem, f: f.score }, score: 1,
    reason: `Pick up where you left off: ${f.episodes > 1 ? `episodes ${from}–${from + f.episodes - 1}` : `episode ${from}`}.`,
  }
}

function reasonFor(item, f, personal) {
  if (personal.because && f.p >= 0.3) return `Close to ${personal.because.name}, which you ${personal.via}.`
  // The fetcher decides `hidden` (ADR 0002); an older catalogue without it never makes the claim.
  if (item.hidden === true && item.threads >= 3) return `A hidden gem: recommended in ${item.threads} threads, but not widely seen.`
  if (isFresh(item)) return `New${item.channel ? ` from ${item.channel}` : ''}, uploaded in the last two weeks.`
  if (item.platforms >= 2) return `People keep recommending it on Reddit and YouTube.`
  if (item.threads >= 3) return `Recommended in ${item.threads} separate threads.`
  if (item.kind === 'youtube' && item.channel) return `From ${item.channel}.`
  if (f.r >= 0.5) return 'Matches the mood you picked.'
  return 'Fits the time you have.'
}

// Feedback nudges the weights toward whatever drove a liked pick.
export function updateWeights(weights, factors, feedback) {
  const w = { ...DEFAULT_WEIGHTS, ...(weights ?? {}) }
  if (!factors) return w
  const sign = feedback === 'liked' ? 1 : -1
  const mean = FACTORS.reduce((s, k) => s + (factors[k] ?? 0), 0) / FACTORS.length
  for (const k of FACTORS) {
    w[k] = Math.min(0.6, Math.max(0.03, w[k] + 0.04 * sign * ((factors[k] ?? 0) - mean)))
  }
  const sum = FACTORS.reduce((s, k) => s + w[k], 0)
  for (const k of FACTORS) w[k] = Math.round((w[k] / sum) * 1000) / 1000
  return w
}
