package pipeline

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/state"
)

// addLoved adds a title that three Reddit threads recommend equally warmly, so
// titles only differ in language and votes.
func addLoved(st *state.State, id, kind, lang string, votes int) {
	tt := title(id, kind, id, votes, "Drama")
	tt.Lang = lang
	if kind == "youtube" {
		tt.Runtime = 20
	}
	st.Upsert(tt)
	for i := 0; i < 3; i++ {
		st.Titles[id].Mentions = append(st.Titles[id].Mentions, model.Mention{
			Platform: "reddit", ThreadID: fmt.Sprintf("t%d", i), Venue: "movies",
			Author: fmt.Sprintf("u%d", i), Score: 10, Stance: 1,
		})
	}
}

func addPeers(st *state.State, lang string, votes ...int) {
	for _, v := range votes {
		addLoved(st, fmt.Sprintf("%s-%d", lang, v), "movie", lang, v)
	}
}

func catalogByID(st *state.State) map[string]Item {
	byID := map[string]Item{}
	for _, it := range BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil).Items {
		byID[it.ID] = it
	}
	return byID
}

func checkHidden(t *testing.T, items map[string]Item, want map[string]bool) {
	t.Helper()
	for id, w := range want {
		it, ok := items[id]
		if !ok {
			t.Errorf("%s is missing from the catalogue", id)
		} else if it.Hidden != w {
			t.Errorf("%s: hidden = %v, want %v", id, it.Hidden, w)
		}
	}
}

// ADR 0002: 22 Hindi titles, median 142 votes, like the real catalogue.
func TestHiddenIsTheLowerHalfOfTheLanguage(t *testing.T) {
	st := state.New()
	addPeers(st, "hi", 12, 30, 45, 75, 90, 105, 118, 130, 138, 146, 155, 180, 200, 225, 239, 290, 400, 1200)
	addLoved(st, "Gullak", "tv", "hi", 52)
	addLoved(st, "Panchayat", "tv", "hi", 167)
	addLoved(st, "Andhadhun", "movie", "hi", 682)
	addLoved(st, "3 Idiots", "movie", "hi", 2945)

	checkHidden(t, catalogByID(st), map[string]bool{
		"Gullak": true, "Panchayat": false, "Andhadhun": false, "3 Idiots": false,
		"hi-12":  true,  // the card hides votes under 20, the rule still sees them
		"hi-146": true,  // 10 of 22 have fewer
		"hi-155": false, // exactly half have fewer
	})
}

// ADR 0002, Amendment A: TMDB votes stay low for some well-known titles.
func TestListedTitleIsNeverHiddenAndKeepsItsGem(t *testing.T) {
	st := state.New()
	addPeers(st, "hi", 12, 30, 45, 75, 90, 105, 118, 130, 138, 146, 155, 180, 200, 225, 239, 290, 400, 1200)
	addLoved(st, "Delhi Crime", "tv", "hi", 60)
	addLoved(st, "Gullak", "tv", "hi", 52)

	build := func(notHidden []string) map[string]Item {
		byID := map[string]Item{}
		for _, it := range BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, notHidden, nil).Items {
			byID[it.ID] = it
		}
		return byID
	}
	plain, listed := build(nil), build([]string{"Delhi Crime"})

	checkHidden(t, plain, map[string]bool{"Delhi Crime": true, "Gullak": true})
	checkHidden(t, listed, map[string]bool{"Delhi Crime": false, "Gullak": true})
	if a, b := plain["Delhi Crime"].Gem, listed["Delhi Crime"].Gem; a != b || a == 0 {
		t.Errorf("gem = %.2f unlisted and %.2f listed, want the same non-zero value", a, b)
	}
}

func TestHiddenIsCappedAtAThousandVotes(t *testing.T) {
	st := state.New()
	addPeers(st, "en", 999, 1000, 4000)
	for i := 0; i < 20; i++ {
		addPeers(st, "en", 8000+i*1000)
	}
	checkHidden(t, catalogByID(st), map[string]bool{"en-999": true, "en-1000": false, "en-4000": false})
}

func TestHiddenInASmallLanguageMeansUnder50Votes(t *testing.T) {
	st := state.New()
	addPeers(st, "ta", 0, 1, 49, 50, 193, 300, 400, 500)
	// Neither YouTube nor other languages make Tamil a big language.
	for i := 0; i < 20; i++ {
		addLoved(st, fmt.Sprintf("yt:%d", i), "youtube", "ta", 0)
	}
	addPeers(st, "hi", 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180)

	checkHidden(t, catalogByID(st), map[string]bool{"ta-0": false, "ta-1": true, "ta-49": true, "ta-50": false})
}

func TestZeroVotesIsNotHiddenInABigLanguage(t *testing.T) {
	st := state.New()
	addPeers(st, "hi", 0, 1)
	for i := 0; i < 20; i++ {
		addPeers(st, "hi", 100+i)
	}
	checkHidden(t, catalogByID(st), map[string]bool{"hi-0": false, "hi-1": true})
}

func TestYouTubeIsNeverHiddenAndKeepsItsGemRank(t *testing.T) {
	st := state.New()
	addLoved(st, "yt:a", "youtube", "hi", 30)
	addPeers(st, "hi", 10, 20, 500) // more votes, lower raw gem
	items := catalogByID(st)
	checkHidden(t, items, map[string]bool{"yt:a": false, "hi-10": true})
	// Only hi-500 ranks below it: 1 of 4, with no discount for the two
	// films that have fewer votes.
	if got := items["yt:a"].Gem; got != 0.25 {
		t.Errorf("YouTube gem = %.2f, want its plain rank 0.25", got)
	}
}

func TestGemFavoursTitlesLessSeenThanTheirPeers(t *testing.T) {
	st := state.New()
	addPeers(st, "hi", 100, 200, 300, 400, 900)
	addPeers(st, "en", 950, 9000, 12000, 15000, 20000)
	items := catalogByID(st)
	if a, b := items["hi-100"].Gem, items["hi-900"].Gem; a <= b {
		t.Errorf("same love and language: fewer votes should win, got %.2f vs %.2f", a, b)
	}
	// 950 votes is little for English, 900 is a lot for Hindi.
	if a, b := items["en-950"].Gem, items["hi-900"].Gem; a <= b {
		t.Errorf("same love: the least seen English title should beat the most seen Hindi one, got %.2f vs %.2f", a, b)
	}
	// No English title has fewer votes than en-950, so it keeps its whole
	// rank; hi-900 loses 4/5 of its own.
	if got := items["en-950"].Gem; got != 0.4 {
		t.Errorf("en-950 gem = %.2f, want its full rank 0.40", got)
	}
	if got := items["hi-900"].Gem; got != 0.1 {
		t.Errorf("hi-900 gem = %.2f, want 0.5 x (1 - 4/5) = 0.10", got)
	}
}

func TestHiddenIsOmittedWhenFalse(t *testing.T) {
	for hidden, want := range map[bool]bool{true: true, false: false} {
		b, err := json.Marshal(Item{Hidden: hidden})
		if err != nil {
			t.Fatal(err)
		}
		if got := strings.Contains(string(b), `"hidden":true`); got != want || strings.Contains(string(b), `"hidden":false`) {
			t.Errorf("Hidden=%v encodes as %s", hidden, b)
		}
	}
}
