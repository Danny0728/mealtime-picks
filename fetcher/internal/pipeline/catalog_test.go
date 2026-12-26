package pipeline

import (
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/score"
	"mealtime/fetcher/internal/state"
)

// The family-safe rule of ADR 0001: safe needs positive evidence.
func TestFamilySafe(t *testing.T) {
	const blocked = "tmdb:tv:39340"
	dark := func(v float64) map[string]float64 { return map[string]float64{"dark": v} }
	tests := []struct {
		name    string
		title   model.Title
		aspects map[string]float64
		want    bool
	}{
		{"Afsos-like: tv, no cert, a bit dark", model.Title{Kind: "tv", Genres: []string{"Drama", "Comedy"}}, dark(0.13), false},
		{"U/A 16+", model.Title{Kind: "movie", Certification: "U/A 16+"}, nil, false},
		{"UA 16+", model.Title{Kind: "movie", Certification: "UA 16+"}, nil, false},
		{"A", model.Title{Kind: "movie", Certification: "A"}, nil, false},
		{"UA with a trailing space", model.Title{Kind: "movie", Certification: "UA "}, nil, true},
		{"U/A 13+", model.Title{Kind: "movie", Certification: "U/A 13+"}, nil, true},
		{"U/A 13+ thriller", model.Title{Kind: "tv", Certification: "U/A 13+", Genres: []string{"Thriller"}}, nil, true},
		{"U tv crime", model.Title{Kind: "tv", Certification: "U", Genres: []string{"Crime"}}, nil, false},
		{"U tv war & politics", model.Title{Kind: "tv", Certification: "U", Genres: []string{"War & Politics"}}, nil, false},
		{"U/A 7+ tv mystery", model.Title{Kind: "tv", Certification: "U/A 7+", Genres: []string{"Mystery"}}, nil, false},
		{"U tv mystery for kids", model.Title{Kind: "tv", Certification: "U", Genres: []string{"Mystery", "Kids"}}, nil, true},
		{"U film crime", model.Title{Kind: "movie", Certification: "U", Genres: []string{"Crime"}}, nil, true},
		{"U tv comedy", model.Title{Kind: "tv", Certification: "U", Genres: []string{"Comedy"}}, nil, true},
		{"no cert, family", model.Title{Kind: "movie", Genres: []string{"Family"}}, nil, true},
		{"no cert, family but thriller", model.Title{Kind: "movie", Genres: []string{"Family", "Thriller"}}, nil, false},
		{"no cert, animation only", model.Title{Kind: "tv", Genres: []string{"Animation"}}, nil, false},
		{"unknown cert counts as none", model.Title{Kind: "movie", Certification: "NR", Genres: []string{"Comedy"}}, nil, false},
		{"U in India, TV-14 in the US", model.Title{Kind: "tv", Certification: "U", CertUS: "TV-14", Genres: []string{"Crime"}}, nil, true},
		{"U in India, TV-MA in the US", model.Title{Kind: "tv", Certification: "U", CertUS: "TV-MA"}, nil, false},
		{"only a US rating", model.Title{Kind: "movie", CertUS: "PG-13"}, nil, true},
		{"id in unsafeIds", model.Title{ID: blocked, Kind: "tv", Certification: "U", Genres: []string{"Comedy"}}, nil, false},
		{"adult flag", model.Title{Kind: "movie", Certification: "U", Adult: true}, nil, false},
		{"dark at the limit", model.Title{Kind: "movie", Certification: "U"}, dark(0.2), false},
		{"dark under the limit", model.Title{Kind: "movie", Certification: "U"}, dark(0.19), true},
		{"not for kids", model.Title{Kind: "movie", Certification: "U"}, map[string]float64{"notkids": 0.1}, false},
		{"youtube, family talk but not curated", model.Title{Kind: "youtube"}, map[string]float64{"family": 0.3}, false},
		{"youtube, curated", model.Title{Kind: "youtube", ChannelSafe: true}, nil, true},
		{"youtube, curated but dark", model.Title{Kind: "youtube", ChannelSafe: true}, dark(0.2), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := familySafe(tt.title, score.Signals{Aspects: tt.aspects}, map[string]bool{blocked: true})
			if got != tt.want {
				t.Errorf("familySafe = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestStrictestAge(t *testing.T) {
	tests := []struct {
		in, us string
		age    int
		known  bool
	}{
		{"U", "TV-14", 13, true},
		{"U", "TV-MA", 18, true},
		{"A", "PG", 18, true},
		{"", "PG", 7, true},
		{"u/a 7+", "", 7, true},
		{"U/A 16+", "NR", 16, true},
		{"", "", 0, false},
		{"NR", "weird", 0, false},
	}
	for _, tt := range tests {
		age, known := strictestAge(model.Title{Certification: tt.in, CertUS: tt.us})
		if age != tt.age || known != tt.known {
			t.Errorf("IN %q + US %q = %d, %v; want %d, %v", tt.in, tt.us, age, known, tt.age, tt.known)
		}
	}
}

func TestCatalogCarriesUSRatingAndUnsafeIDs(t *testing.T) {
	st := state.New()
	rated := title("tmdb:tv:20", "tv", "Rated", 300, "Comedy")
	rated.Certification, rated.CertUS = "U", "TV-14"
	st.Upsert(rated)
	blocked := title("tmdb:tv:39340", "tv", "2 Broke Girls", 300, "Comedy")
	blocked.Certification = "U"
	st.Upsert(blocked)

	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	cat := BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, cfg.UnsafeIDs)
	byID := map[string]Item{}
	for _, it := range cat.Items {
		byID[it.ID] = it
	}
	if it := byID["tmdb:tv:20"]; it.Cert != "U" || it.CertUS != "TV-14" || !it.Safe {
		t.Errorf("want cert U, certUS TV-14, safe; got %q, %q, %v", it.Cert, it.CertUS, it.Safe)
	}
	if it, ok := byID["tmdb:tv:39340"]; !ok || it.Safe {
		t.Errorf("a title in config.json's unsafeIds should be listed but not safe: listed=%v safe=%v", ok, it.Safe)
	}
}
