package discover_test

import (
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/discover"
)

func TestRecommendationQueriesRotateThroughNewLanguages(t *testing.T) {
	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	run := cfg.Budgets.YouTubeSearches / 2 // what the pipeline has budget for
	ran := map[string]bool{}
	start := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	for d := 0; d < 14; d++ {
		now := start.AddDate(0, 0, d)
		qs := discover.RecommendationQueries(cfg.YouTube.RecommendationQueries, cfg.Languages, now)
		again := discover.RecommendationQueries(cfg.YouTube.RecommendationQueries, cfg.Languages, now.Add(23*time.Hour))
		if !reflect.DeepEqual(qs, again) {
			t.Fatalf("%s: order differs within one date:\n%v\n%v", now.Format(time.DateOnly), qs, again)
		}
		for _, q := range qs[:run] {
			for _, name := range []string{"tamil", "telugu", "malayalam"} {
				if strings.Contains(q, name) {
					ran[name] = true
				}
			}
		}
	}
	if len(ran) != 3 {
		t.Errorf("over 14 days only %v ran", ran)
	}
}

func TestRecommendationQueriesKeepEveryQueryOnce(t *testing.T) {
	configured := []string{"must watch tamil movies", "hidden gem movies you missed"}
	got := discover.RecommendationQueries(configured, []string{"en", "ta"}, time.Unix(1_790_000_000, 0))
	slices.Sort(got)
	want := []string{"best tamil web series", "hidden gem movies you missed", "must watch tamil movies"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("queries = %v, want %v", got, want)
	}
}
