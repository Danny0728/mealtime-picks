package pipeline

import (
	"fmt"
	"io"
	"log"
	"strings"
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/discover"
	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/state"
)

func title(id, kind, name string, votes int, genres ...string) model.Title {
	return model.Title{
		ID: id, Kind: kind, Name: name, Year: 2018, Lang: "hi", VoteCount: votes, VoteAverage: 8,
		Genres: genres, Providers: []string{"netflix"}, DetailsLoaded: true, Runtime: 110, EpisodeMin: 30,
	}
}

// A small hand-built world: one hugely popular show, two quietly loved ones.
func world(t *testing.T) (*Pipeline, *state.State) {
	st := state.New()
	gullak := title("tmdb:tv:3", "tv", "Gullak", 120, "Comedy", "Family")
	gullak.Certification = "U"
	for _, tt := range []model.Title{
		title("tmdb:tv:1", "tv", "Breaking Bad", 15000, "Drama", "Crime"),
		title("tmdb:tv:2", "tv", "Panchayat", 300, "Comedy", "Drama"),
		gullak,
		title("tmdb:movie:4", "movie", "Overhyped Film", 2000, "Action"),
	} {
		st.Upsert(tt)
	}
	p := New(config.Config{}, config.Secrets{}, st, &discover.Feedback{}, log.New(io.Discard, "", 0))
	p.Now = time.Unix(1_790_000_000, 0)
	p.buildGazetteer()
	return p, st
}

func TestEndToEnd(t *testing.T) {
	p, st := world(t)
	for i := 0; i < 6; i++ {
		th := model.Thread{Platform: "reddit", ID: fmt.Sprintf("t%d", i), Venue: "televisionsuggestions", Title: "Recommend me a wholesome show"}
		p.ingest(th, []model.Comment{
			{Platform: "reddit", ThreadID: th.ID, Venue: th.Venue, Author: fmt.Sprintf("u%d", i), Text: "Panchayat! hilarious and wholesome, great with family", Score: 40, TopLevel: true},
			{Platform: "reddit", ThreadID: th.ID, Venue: th.Venue, Author: fmt.Sprintf("v%d", i), Text: "**Gullak** is so heartwarming, watch it with your parents", Score: 25, TopLevel: true},
			{Platform: "reddit", ThreadID: th.ID, Venue: th.Venue, Author: fmt.Sprintf("w%d", i), Text: "Breaking Bad obviously", Score: 30, TopLevel: true},
		})
	}
	bad := model.Thread{Platform: "reddit", ID: "o1", Venue: "movies", Title: "Most overrated films?"}
	var cs []model.Comment
	for i := 0; i < 5; i++ {
		cs = append(cs, model.Comment{Platform: "reddit", ThreadID: "o1", Venue: "movies", Author: fmt.Sprintf("x%d", i), Text: "Overhyped Film, boring and predictable", Score: 50, TopLevel: true})
	}
	p.ingest(bad, cs)

	cat := BuildCatalog(st, p.stats, "IN", p.Now, 8, 90, nil, nil, nil)
	byID := map[string]Item{}
	for _, it := range cat.Items {
		byID[it.ID] = it
	}
	if _, ok := byID["tmdb:movie:4"]; ok {
		t.Errorf("a title the crowd warns against should be dropped")
	}
	pan, bb := byID["tmdb:tv:2"], byID["tmdb:tv:1"]
	if pan.Gem <= bb.Gem {
		t.Errorf("Panchayat should be more of a hidden gem than Breaking Bad: %.2f vs %.2f", pan.Gem, bb.Gem)
	}
	if pan.Threads != 6 {
		t.Errorf("want 6 recommending threads, got %d", pan.Threads)
	}
	if pan.Moods["funny"] == 0 || byID["tmdb:tv:3"].Moods["feelgood"] == 0 {
		t.Errorf("moods missing: %v / %v", pan.Moods, byID["tmdb:tv:3"].Moods)
	}
	if !contains(pan.Similar, "tmdb:tv:3") {
		t.Errorf("Panchayat and Gullak are recommended together; want them similar, got %v", pan.Similar)
	}
	if !byID["tmdb:tv:3"].Safe {
		t.Errorf("Gullak should be family-safe")
	}
	if bb.Safe {
		t.Errorf("uncertified crime drama should not be family-safe by default")
	}
}

func TestPoolsReachBeyondHomeLanguages(t *testing.T) {
	b := config.Budgets{TMDBPoolPagesPerLanguage: 10, WorldPoolPages: 6, KoreanPoolPages: 4, AnimePoolPages: 8}
	got := map[string]int{}
	for _, p := range pools(b, []string{"hi", "en"}) {
		got[p.Pool.Lang+"/"+p.Pool.Genres] = p.Pages
	}
	want := map[string]int{"hi/": 10, "en/": 10, "/": 6, "ko/": 4, "ja/16": 8}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("pools = %v, want %v", got, want)
	}
	// A pool with no budget is skipped, and a home language isn't fetched twice.
	for _, p := range pools(config.Budgets{TMDBPoolPagesPerLanguage: 10, KoreanPoolPages: 4}, []string{"ko"}) {
		if p.Pool.Lang == "" || p.Pages != 10 {
			t.Errorf("unexpected pool %+v", p)
		}
	}
}

func TestCatalogCarriesPlatformLogos(t *testing.T) {
	_, st := world(t)
	st.PlatformLogos = map[string]string{"netflix": "https://image.tmdb.org/t/p/w92/n.jpg"}
	cat := BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil)
	if cat.PlatformLogos["netflix"] != "https://image.tmdb.org/t/p/w92/n.jpg" {
		t.Errorf("catalog should carry the platform logos, got %v", cat.PlatformLogos)
	}
}

func TestAnimeGetsTheAnimeMood(t *testing.T) {
	_, st := world(t)
	a := title("tmdb:tv:9", "tv", "Death Note", 4000, "Animation", "Mystery")
	a.Lang = "ja"
	st.Upsert(a)
	k := title("tmdb:tv:10", "tv", "Death's Game", 900, "Drama")
	k.Lang = "ko"
	st.Upsert(k)

	cat := BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil)
	byID := map[string]Item{}
	for _, it := range cat.Items {
		byID[it.ID] = it
	}
	if got := byID["tmdb:tv:9"].Moods["anime"]; got != 1 {
		t.Errorf("Japanese animation should be anime, got mood %.2f", got)
	}
	if got := byID["tmdb:tv:10"].Moods["anime"]; got != 0 {
		t.Errorf("a Korean drama isn't anime, got mood %.2f", got)
	}
}

func TestCatalogCarriesCardDetails(t *testing.T) {
	_, st := world(t)
	pan := st.Titles["tmdb:tv:2"]
	pan.Title.Overview = "A city graduate becomes secretary of a village panchayat. " + strings.Repeat("He slowly settles in and the village grows on him. ", 10)
	pan.Title.Certification = "UA 13+"
	pan.Title.Cast = []string{"Jitendra Kumar", "Raghubir Yadav", "Neena Gupta"}
	st.Titles["tmdb:tv:3"].Title.VoteCount = 12 // too few votes to show a rating
	st.Upsert(model.Title{ID: "yt:abc", Kind: "youtube", Name: "Stand-up set", Runtime: 20, Overview: "Links: http://…", Channel: "Comic", ViewCount: 900000, LikeCount: 40000, Providers: []string{"youtube"}})

	cat := BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil)
	byID := map[string]Item{}
	for _, it := range cat.Items {
		byID[it.ID] = it
	}
	p := byID["tmdb:tv:2"]
	if p.Rating != 8 || p.Votes != 300 || p.Cert != "UA 13+" || len(p.Cast) != 3 {
		t.Errorf("details missing: %+v", p)
	}
	if len(p.Overview) > 300 || !strings.HasPrefix(p.Overview, "A city graduate") || !strings.HasSuffix(p.Overview, ".") {
		t.Errorf("long overviews should be cut at a sentence end within 300 chars, got %d chars: %q", len(p.Overview), p.Overview)
	}
	if g := byID["tmdb:tv:3"]; g.Rating != 0 {
		t.Errorf("a rating from 12 votes shouldn't be shown, got %.1f", g.Rating)
	}
	if y, ok := byID["yt:abc"]; !ok || y.Overview != "" || y.Views != 900000 {
		t.Errorf("YouTube should carry views but no description: %+v", y)
	}
}

func TestFeedbackTrustsVenues(t *testing.T) {
	p, st := world(t)
	th := model.Thread{Platform: "reddit", ID: "a", Venue: "IndianTeleVision", Title: "Recommend shows"}
	p.ingest(th, []model.Comment{{Platform: "reddit", ThreadID: "a", Venue: th.Venue, Author: "fan1", Text: "Gullak, lovely", Score: 10, TopLevel: true}})
	before := st.Venue("reddit", "IndianTeleVision").Trust()
	p.Feedback = &discover.Feedback{}
	p.Feedback.History = append(p.Feedback.History, struct {
		ID       string `json:"id"`
		Status   string `json:"status"`
		Feedback string `json:"feedback"`
	}{"tmdb:tv:3", "picked", "liked"})
	p.applyFeedback()
	p.applyFeedback() // applied once only
	v := st.Venue("reddit", "IndianTeleVision")
	if v.Liked != 1 || v.Trust() <= before {
		t.Errorf("liking a pick should raise its venue's trust once: liked=%d trust %.2f -> %.2f", v.Liked, before, v.Trust())
	}
	if st.Author("reddit", "fan1").Credibility() <= 1 {
		t.Errorf("author credibility should rise")
	}
}

func TestSeenRatingsDontTouchTrust(t *testing.T) {
	p, st := world(t)
	th := model.Thread{Platform: "reddit", ID: "a", Venue: "IndianTeleVision", Title: "Recommend shows"}
	p.ingest(th, []model.Comment{{Platform: "reddit", ThreadID: "a", Venue: th.Venue, Author: "fan1", Text: "Gullak, lovely", Score: 10, TopLevel: true}})
	before := st.Venue("reddit", "IndianTeleVision").Trust()
	p.Feedback = &discover.Feedback{Seen: []string{"tmdb:tv:3"}, SeenRatings: map[string]string{"tmdb:tv:3": "liked"}}
	p.applyFeedback()
	if v := st.Venue("reddit", "IndianTeleVision"); v.Liked != 0 || v.Trust() != before {
		t.Errorf("a title watched elsewhere shouldn't credit the venue: liked=%d trust %.2f -> %.2f", v.Liked, before, v.Trust())
	}
}

func contains(xs []string, s string) bool {
	for _, x := range xs {
		if x == s {
			return true
		}
	}
	return false
}
