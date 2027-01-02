import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openUrl } from './links.js'
import { ALL_PLATFORMS } from './store.js'

const tmdb = 'https://www.themoviedb.org/tv/1/watch?locale=IN'
const HOSTS = {
  netflix: 'www.netflix.com', prime: 'www.primevideo.com', jiohotstar: 'www.hotstar.com', sonyliv: 'www.sonyliv.com',
  zee5: 'www.zee5.com', crunchyroll: 'www.crunchyroll.com', youtube: 'www.youtube.com',
}

test('every service in Setup opens on its own site, with the title in the link', () => {
  for (const { id } of ALL_PLATFORMS) {
    const url = new URL(openUrl({ kind: 'tv', name: 'Tom & Jerry?', link: tmdb }, id))
    assert.equal(url.hostname, HOSTS[id], id)
    assert.ok([...url.searchParams.values()].includes('Tom & Jerry?'), id)
  }
})

test('a YouTube video opens itself; an unknown service falls back to TMDB', () => {
  const link = 'https://www.youtube.com/watch?v=abc'
  assert.equal(openUrl({ kind: 'youtube', name: 'Set', link }, 'youtube'), link)
  assert.equal(openUrl({ kind: 'movie', name: 'X', link: tmdb }, 'mxplayer'), tmdb)
})
