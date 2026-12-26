package pipeline

import (
	"io"
	"log"
	"reflect"
	"slices"
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/discover"
	"mealtime/fetcher/internal/state"
)

func shipped(t *testing.T) config.Config {
	t.Helper()
	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

func TestShippedConfigHasSixLanguages(t *testing.T) {
	want := []string{"mr", "hi", "en", "ta", "te", "ml"}
	if got := shipped(t).Languages; !reflect.DeepEqual(got, want) {
		t.Errorf("languages = %v, want %v", got, want)
	}
}

func TestShippedPoolsIncludeSouthIndianLanguages(t *testing.T) {
	cfg := shipped(t)
	got := map[string]int{}
	for _, p := range pools(cfg.Budgets, cfg.Languages) {
		got[p.Pool.Lang] = p.Pages
	}
	for _, l := range []string{"ta", "te", "ml"} {
		if got[l] <= 0 {
			t.Errorf("no pool for %q: %v", l, got)
		}
	}
}

func TestFeedbackLanguagesAreAddedToConfig(t *testing.T) {
	fb := &discover.Feedback{}
	fb.Settings.Languages = []string{"hi", "kn"}
	cfg := config.Config{Languages: []string{"mr", "hi", "en"}}
	p := New(cfg, config.Secrets{}, state.New(), fb, log.New(io.Discard, "", 0))
	want := []string{"mr", "hi", "en", "kn"}
	if got := p.languages(); !reflect.DeepEqual(got, want) {
		t.Errorf("languages() = %v, want %v", got, want)
	}
}

func TestLowerVoteMinimumForRegionalLanguages(t *testing.T) {
	st := state.New()
	for _, l := range []string{"mr", "ta", "te", "ml", "hi", "en"} {
		m := title("tmdb:movie:"+l, "movie", "Quiet "+l, 20)
		m.Lang, m.VoteAverage = l, 7.5
		st.Upsert(m)
	}
	var got []string
	for _, it := range BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil).Items {
		got = append(got, it.Lang)
	}
	slices.Sort(got)
	want := []string{"ml", "mr", "ta", "te"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("kept languages = %v, want %v", got, want)
	}
}
