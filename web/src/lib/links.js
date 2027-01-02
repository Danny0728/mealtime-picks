// Each service's own search page. Phones hand these to the service's app when
// it is installed and accepts the link. SonyLIV's page opens without the title
// filled in.
const SEARCH = {
  youtube: 'https://www.youtube.com/results?search_query=',
  netflix: 'https://www.netflix.com/search?q=',
  prime: 'https://www.primevideo.com/search/?phrase=',
  jiohotstar: 'https://www.hotstar.com/in/explore?search_query=',
  sonyliv: 'https://www.sonyliv.com/search?searchTerm=',
  zee5: 'https://www.zee5.com/search?q=',
  crunchyroll: 'https://www.crunchyroll.com/search?q=',
}

// Where the "Open" button goes: the video itself, or the title's search on its
// service. TMDB's watch page is only for services without a search link here.
export function openUrl(item, platform) {
  if (item.kind === 'youtube' && item.link) return item.link
  const q = encodeURIComponent(item.name)
  if (SEARCH[platform]) return SEARCH[platform] + q
  return item.link || `https://www.themoviedb.org/search?query=${q}`
}
