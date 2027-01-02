package pipeline

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/score"
	"mealtime/fetcher/internal/similar"
	"mealtime/fetcher/internal/state"
)

// Item is one entry in catalog.json, shaped for the app's picker.
type Item struct {
	ID        string   `json:"id"`
	Kind      string   `json:"kind"`
	Name      string   `json:"name"`
	Year      int      `json:"year,omitempty"`
	Lang      string   `json:"lang,omitempty"`
	Runtime   int      `json:"runtime,omitempty"`
	EpMin     int      `json:"epMin,omitempty"`
	Seasons   int      `json:"seasons,omitempty"`
	Genres    []string `json:"genres,omitempty"`
	Providers []string `json:"providers"`
	Link      string   `json:"link,omitempty"`
	Poster    string   `json:"poster,omitempty"`
	Channel   string   `json:"channel,omitempty"`
	// What the card shows so nobody has to google it first.
	Overview  string             `json:"overview,omitempty"`
	Rating    float64            `json:"rating,omitempty"` // TMDB average, only with enough votes
	Votes     int                `json:"votes,omitempty"`
	Cert      string             `json:"cert,omitempty"`
	CertUS    string             `json:"certUS,omitempty"`
	Cast      []string           `json:"cast,omitempty"`
	Views     int64              `json:"views,omitempty"`     // YouTube
	Published string             `json:"published,omitempty"` // YouTube upload date, YYYY-MM-DD
	Safe      bool               `json:"safe"`
	Quality   float64            `json:"q"`
	Gem       float64            `json:"gem"`
	Hidden    bool               `json:"hidden,omitempty"` // less seen than its language peers (ADR 0002)
	Threads   int                `json:"threads,omitempty"`
	Platforms int                `json:"platforms,omitempty"`
	Moods     map[string]float64 `json:"moods,omitempty"`
	Aspects   map[string]float64 `json:"aspects,omitempty"`
	Similar   []string           `json:"sim,omitempty"`
	Popular   bool               `json:"popular,omitempty"`
}

type Catalog struct {
	Version     int    `json:"version"`
	GeneratedAt string `json:"generatedAt"`
	Region      string `json:"region"`
	Sample      bool   `json:"sample"`
	Attribution string `json:"attribution"`
	Stats       Stats  `json:"stats"`
	// Each streaming service's TMDB logo (slug -> URL), for "where it streams" icons.
	PlatformLogos map[string]string `json:"platformLogos,omitempty"`
	Items         []Item            `json:"items"`
}

const maxItems = 3000

// Few people rate titles in these on TMDB, so a lower vote minimum applies
// (ADR 0003).
var smallAudienceLangs = map[string]bool{"mr": true, "ta": true, "te": true, "ml": true}

// A TMDB average from fewer votes than this is too noisy to show.
const minRatingVotes = 20

var riskyGenres = map[string]bool{"Crime": true, "Thriller": true, "Horror": true, "War": true, "War & Politics": true, "Mystery": true}

// Animation alone is not here: plenty of anime is for adults.
var kidGenres = map[string]bool{"Family": true, "Kids": true}

// BuildCatalog scores every title and writes the app's catalog.
// Titles in unsafeIDs are never marked family-safe, titles in notHiddenIDs are
// never marked hidden; ageTiers are the reviewed ages.
func BuildCatalog(st *state.State, stats Stats, region string, now time.Time, ytMin, ytMax int, unsafeIDs, notHiddenIDs []string, ageTiers map[string]config.AgeTier) Catalog {
	unsafe := map[string]bool{}
	for _, id := range unsafeIDs {
		unsafe[id] = true
	}
	notHidden := map[string]bool{}
	for _, id := range notHiddenIDs {
		notHidden[id] = true
	}
	type scored struct {
		ts  *state.TitleState
		sig score.Signals
		q   float64
	}
	var keep []scored
	for _, ts := range st.Titles {
		t := ts.Title
		sig := score.Compute(ts, st)
		var q float64
		switch t.Kind {
		case "youtube":
			if t.Adult || t.Runtime < ytMin || t.Runtime > ytMax {
				continue
			}
			q = youtubeQuality(ts, sig)
		default:
			if !t.DetailsLoaded || len(t.Providers) == 0 || t.Adult {
				continue
			}
			q = sig.Quality
			if sig.Threads == 0 {
				// No community signal yet: fall back to TMDB ratings, discounted
				// so real recommendations always outrank them.
				minVotes := 50
				if smallAudienceLangs[t.Lang] {
					minVotes = 15
				}
				if t.VoteCount < minVotes || t.VoteAverage < 6.8 {
					continue
				}
				q = 0.6 * score.Wilson(t.VoteAverage/10*float64(t.VoteCount), float64(t.VoteCount))
			}
		}
		if sig.Against > sig.Love*1.5 && sig.Against > 2 {
			continue // the crowd actively warns against it
		}
		keep = append(keep, scored{ts, sig, q})
	}
	sort.Slice(keep, func(i, j int) bool {
		return keep[i].q+0.5*keep[i].sig.Gem > keep[j].q+0.5*keep[j].sig.Gem
	})
	if len(keep) > maxItems {
		keep = keep[:maxItems]
	}

	// Similarity and moods over the kept titles.
	docs := make([]similar.Doc, 0, len(keep))
	ids := make([]string, 0, len(keep))
	aspects := map[string]map[string]float64{}
	for _, k := range keep {
		docs = append(docs, similar.DocFor(k.ts))
		ids = append(ids, k.ts.Title.ID)
		aspects[k.ts.Title.ID] = k.sig.Aspects
	}
	ix := similar.Build(docs)
	neigh := ix.Neighbours(ids, st, 12)
	moods := ix.Moods(aspects)

	// Normalise gem to 0..1 by rank so the app's weights are comparable.
	gems := make([]float64, 0, len(keep))
	for _, k := range keep {
		gems = append(gems, k.sig.Gem)
	}
	sort.Float64s(gems)
	gemRank := func(g float64) float64 {
		if len(gems) == 0 || g <= 0 {
			return 0
		}
		i := sort.SearchFloat64s(gems, g)
		return float64(i) / float64(len(gems))
	}

	// Votes differ hugely by language, so "less seen" is judged within one.
	votesByLang := map[string][]int{}
	for _, k := range keep {
		if t := k.ts.Title; t.Kind != "youtube" {
			votesByLang[t.Lang] = append(votesByLang[t.Lang], t.VoteCount)
		}
	}
	peers := map[string]score.Peers{}
	for lang, votes := range votesByLang {
		peers[lang] = score.NewPeers(votes)
	}

	// The most-voted titles drive the "tap what you've already seen" grid.
	byVotes := append([]scored{}, keep...)
	sort.Slice(byVotes, func(i, j int) bool { return byVotes[i].ts.Title.VoteCount > byVotes[j].ts.Title.VoteCount })
	popular := map[string]bool{}
	for i := 0; i < len(byVotes) && i < 40; i++ {
		if byVotes[i].ts.Title.Kind != "youtube" {
			popular[byVotes[i].ts.Title.ID] = true
		}
	}

	cat := Catalog{
		Version:       1,
		GeneratedAt:   now.UTC().Format(time.RFC3339),
		Region:        region,
		Attribution:   "Title data from TMDB. Where-to-watch data from JustWatch via TMDB.",
		Stats:         stats,
		PlatformLogos: st.PlatformLogos,
	}
	for _, k := range keep {
		t := k.ts.Title
		it := Item{
			ID: t.ID, Kind: t.Kind, Name: t.Name, Year: t.Year, Lang: t.Lang,
			Runtime: t.Runtime, EpMin: t.EpisodeMin, Seasons: t.Seasons,
			Genres: t.Genres, Providers: t.Providers, Link: t.Link, Poster: t.Poster, Channel: t.Channel,
			Quality: r2(k.q), Gem: r2(gemRank(k.sig.Gem)), Threads: k.sig.Threads, Platforms: k.sig.Platforms,
			Moods: moods[t.ID], Aspects: k.sig.Aspects, Popular: popular[t.ID],
		}
		if it.Providers == nil {
			it.Providers = []string{}
		}
		if isAnime(t) {
			if it.Moods == nil {
				it.Moods = map[string]float64{}
			}
			it.Moods["anime"] = 1
		}
		if t.Kind == "youtube" {
			// YouTube descriptions are mostly links and plugs; the title says enough.
			it.Views = t.ViewCount
			if len(t.PublishedAt) >= 10 {
				it.Published = t.PublishedAt[:10]
			}
		} else {
			p := peers[t.Lang]
			it.Gem = r2(gemRank(k.sig.Gem) * (1 - p.Pct(t.VoteCount)))
			it.Hidden = !notHidden[t.ID] && p.Hidden(t.VoteCount)
			it.Overview, it.Cert, it.CertUS, it.Cast = trimOverview(t.Overview, 300), t.Certification, t.CertUS, t.Cast
			if t.VoteCount >= minRatingVotes {
				it.Rating, it.Votes = math.Round(t.VoteAverage*10)/10, t.VoteCount
			}
		}
		if t.Kind == "youtube" {
			if it.Moods == nil {
				it.Moods = map[string]float64{}
			}
			for _, m := range t.ChannelMoods {
				it.Moods[m] = math.Max(it.Moods[m], 0.8)
			}
		}
		it.Safe = familySafe(t, k.sig, unsafe, ageTiers)
		for _, n := range neigh[t.ID] {
			it.Similar = append(it.Similar, n.ID)
		}
		cat.Items = append(cat.Items, it)
	}
	return cat
}

func youtubeQuality(ts *state.TitleState, sig score.Signals) float64 {
	t := ts.Title
	if t.ViewCount <= 0 {
		return 0.2 * sig.Quality
	}
	likeRate := float64(t.LikeCount) / float64(t.ViewCount)
	reach := 1 - math.Exp(-float64(t.ViewCount)/50000)
	engagement := math.Min(1, likeRate/0.04) * reach
	crowd := score.Wilson(sig.Love, sig.Love+sig.Against)
	return 0.55*engagement + 0.45*crowd
}

// familySafe is the Sweet rule (ADR 0001, Amendments A, C and E): nothing grim or
// risky, and for age 7 at most (see effectiveAge). The picker applies
// the same rule (isSafe in web/src/lib/picker.js); change both together.
func familySafe(t model.Title, sig score.Signals, unsafeIDs map[string]bool, tiers map[string]config.AgeTier) bool {
	if t.Adult || unsafeIDs[t.ID] || sig.Aspects["notkids"] >= 0.1 || sig.Aspects["dark"] >= 0.1 {
		return false
	}
	if t.Kind == "youtube" {
		return t.ChannelSafe
	}
	if hasGenre(t, riskyGenres) && !hasGenre(t, kidGenres) {
		return false
	}
	return effectiveAge(t, tiers) <= 7
}

// Ages of the reviewed tiers. A title nobody has reviewed counts as 18.
var tierAges = map[string]int{"all": 0, "13": 13, "16": 16, "18": 18}

// effectiveAge is the age that counts (ADR 0001, Amendments C and E). The picker
// applies the same rule (effectiveAge in web/src/lib/picker.js); change both
// together.
func effectiveAge(t model.Title, tiers map[string]config.AgeTier) int {
	age, rated := strictestAge(t)
	_, ratedUS := model.CertAge(t.CertUS)
	tier, tiered := tierAges[tiers[t.ID].Tier]
	// TMDB's Indian "U" on TV is unreliable (The Handmaid's Tale has one), so a
	// mild certificate needs a US rating or a kids genre to back it up, and on
	// a risky show it never counts.
	unproven := t.Kind == "tv" && age <= 7 && !hasGenre(t, kidGenres) && (!ratedUS || hasGenre(t, riskyGenres))
	switch {
	case !rated || unproven:
		if tiered {
			return tier
		}
		return 18
	default:
		// A tier can raise a certificate, Indian or US, never lower it.
		return max(age, tier)
	}
}

// strictestAge is the higher of the Indian and US ages; false when neither is known.
func strictestAge(t model.Title) (int, bool) {
	in, okIN := model.CertAge(t.Certification)
	us, okUS := model.CertAge(t.CertUS)
	return max(in, us), okIN || okUS
}

func hasGenre(t model.Title, set map[string]bool) bool {
	for _, g := range t.Genres {
		if set[g] {
			return true
		}
	}
	return false
}

// TMDB's genre id for animation, in both the movie and tv lists.
const animationGenre = "16"

// isAnime: Japanese animation. Its own mood chip, whatever the genre.
func isAnime(t model.Title) bool {
	if t.Lang != "ja" {
		return false
	}
	for _, g := range t.Genres {
		if g == "Animation" {
			return true
		}
	}
	return false
}

// trimOverview keeps whole sentences up to max bytes; a first sentence that
// is already too long is cut at a word and ends with an ellipsis.
func trimOverview(s string, max int) string {
	s = strings.TrimSpace(s)
	if len(s) <= max {
		return s
	}
	head := s[:max]
	for !utf8.ValidString(head) {
		head = head[:len(head)-1]
	}
	if i := strings.LastIndexAny(head, ".!?"); i > max/3 {
		return head[:i+1]
	}
	if i := strings.LastIndexByte(head[:len(head)-len("…")], ' '); i > 0 {
		return head[:i] + "…"
	}
	return head
}

// KeepDataAge carries generatedAt and stats over from the catalogue at path
// into an offline rebuild, which fetched nothing new. A normal run, or one
// with no catalogue there yet, keeps its own.
func KeepDataAge(cat *Catalog, path string, offline bool) error {
	if !offline {
		return nil
	}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var old Catalog
	if err := json.Unmarshal(b, &old); err != nil {
		return fmt.Errorf("existing catalogue %s: %w", path, err)
	}
	cat.GeneratedAt, cat.Stats = old.GeneratedAt, old.Stats
	return nil
}

func WriteJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0o644)
}

func r2(x float64) float64 { return math.Round(x*100) / 100 }

func round(x float64) float64 { return math.Round(x*100) / 100 }

func logf(n int) float64 { return math.Log1p(float64(n)) }
