package pipeline

import (
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/score"
	"mealtime/fetcher/internal/state"
)

// `safe` is the Sweet rule of ADR 0001 with Amendments A and C.
func TestFamilySafe(t *testing.T) {
	const blocked = "tmdb:tv:39340"
	tiers := map[string]config.AgeTier{
		"all": {Tier: "all"}, "teen": {Tier: "13"}, "older": {Tier: "16"}, "adult": {Tier: "18"},
	}
	dark := func(v float64) map[string]float64 { return map[string]float64{"dark": v} }
	movie := func(cert string, genres ...string) model.Title {
		return model.Title{Kind: "movie", Certification: cert, Genres: genres}
	}
	tv := func(cert string, genres ...string) model.Title {
		return model.Title{Kind: "tv", Certification: cert, Genres: genres}
	}
	listed := func(id string, t model.Title) model.Title { t.ID = id; return t }
	tests := []struct {
		name    string
		title   model.Title
		aspects map[string]float64
		want    bool
	}{
		{"U/A 16+", movie("U/A 16+"), nil, false},
		{"A", movie("A"), nil, false},
		{"U/A 13+", movie("U/A 13+"), nil, false},
		{"U/A 7+", movie("U/A 7+"), nil, true},
		{"U tv crime", tv("U", "Crime"), nil, false},
		{"U tv war & politics", tv("U", "War & Politics"), nil, false},
		{"U tv mystery for kids", tv("U", "Mystery", "Kids"), nil, true},
		{"U film crime", movie("U", "Crime"), nil, false},
		{"U film crime for families", movie("U", "Crime", "Family"), nil, true},
		{"U tv comedy, no US rating, unlisted", tv("U", "Comedy"), nil, false},
		{"U tv comedy, tier all", listed("all", tv("U", "Comedy")), nil, true},
		{"U tv comedy, TV-PG in the US", model.Title{Kind: "tv", Certification: "U", CertUS: "TV-PG", Genres: []string{"Comedy"}}, nil, true},
		{"U tv for kids, unlisted", tv("U", "Kids"), nil, true},
		{"U film, unlisted", movie("U", "Comedy"), nil, true},
		{"U film, tier 13", listed("teen", movie("U", "Comedy")), nil, false},
		{"U in India, TV-14 in the US", model.Title{Kind: "tv", Certification: "U", CertUS: "TV-14"}, nil, false},
		{"only a US rating", model.Title{Kind: "movie", CertUS: "PG"}, nil, true},
		{"unrated, tier all", listed("all", tv("", "Comedy")), nil, true},
		{"unknown cert, tier all", listed("all", movie("NR", "Comedy")), nil, true},
		{"unrated, tier 13", listed("teen", movie("", "Family")), nil, false},
		{"unrated, tier 16", listed("older", movie("", "Comedy")), nil, false},
		{"unrated, tier 18", listed("adult", movie("", "Comedy")), nil, false},
		{"unrated, unlisted, even a family film", movie("", "Family"), nil, false},
		{"A film, tier all", listed("all", movie("A")), nil, false},
		{"tier all but risky", listed("all", movie("", "Thriller")), nil, false},
		{"tier all but a bit dark", listed("all", tv("", "Drama")), dark(0.13), false},
		{"id in unsafeIds", listed(blocked, tv("U", "Comedy")), nil, false},
		{"adult flag", model.Title{Kind: "movie", Certification: "U", Adult: true}, nil, false},
		{"dark at the limit", movie("U"), dark(0.1), false},
		{"dark under the limit", movie("U"), dark(0.09), true},
		{"not for kids", movie("U"), map[string]float64{"notkids": 0.1}, false},
		{"youtube, family talk but not curated", model.Title{Kind: "youtube"}, map[string]float64{"family": 0.3}, false},
		{"youtube, curated", model.Title{Kind: "youtube", ChannelSafe: true}, nil, true},
		{"youtube, curated but a bit dark", model.Title{Kind: "youtube", ChannelSafe: true}, dark(0.1), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := familySafe(tt.title, score.Signals{Aspects: tt.aspects}, map[string]bool{blocked: true}, tiers)
			if got != tt.want {
				t.Errorf("familySafe = %v, want %v", got, tt.want)
			}
		})
	}
}

// Every reviewed tier is one the rule knows and says why.
func TestShippedAgeTiers(t *testing.T) {
	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.AgeTiers) == 0 {
		t.Fatal("age_tiers.json is empty")
	}
	for id, tier := range cfg.AgeTiers {
		if (tier.Tier != "all" && tier.Tier != "13" && tier.Tier != "16" && tier.Tier != "18") || tier.Reason == "" {
			t.Errorf("%s: tier %q, reason %q", id, tier.Tier, tier.Reason)
		}
	}
}

// Without a usable certificate the reviewed tier gives the age, else 18.
func TestEffectiveAgeFromTier(t *testing.T) {
	for tier, want := range map[string]int{"all": 0, "13": 13, "16": 16, "18": 18, "": 18} {
		tiers := map[string]config.AgeTier{"x": {Tier: tier}}
		if got := effectiveAge(model.Title{ID: "x"}, tiers); got != want {
			t.Errorf("tier %q: age %d, want %d", tier, got, want)
		}
	}
}

// ADR 0001, Amendments C and E: which of the certificates and the tier count. The
// same cases, as levels, are in web/src/lib/picker.test.js.
func TestEffectiveAge(t *testing.T) {
	tests := []struct {
		name, kind, in, us, genre, tier string
		want                            int
	}{
		{"U tv comedy, no US rating, unlisted", "tv", "U", "", "Comedy", "", 18},
		{"U tv comedy, unknown US rating", "tv", "U", "NR", "Comedy", "", 18},
		{"U tv comedy, tier all", "tv", "U", "", "Comedy", "all", 0},
		{"U tv comedy, tier 13", "tv", "U", "", "Comedy", "13", 13},
		{"U tv comedy, TV-PG in the US", "tv", "U", "TV-PG", "Comedy", "", 7},
		{"U/A 7+ tv comedy, unlisted", "tv", "U/A 7+", "", "Comedy", "", 18},
		{"U/A 13+ tv comedy, unlisted", "tv", "U/A 13+", "", "Comedy", "", 13},
		{"U tv for kids, unlisted", "tv", "U", "", "Kids", "", 0},
		{"U tv for kids, tier 13", "tv", "U", "", "Kids", "13", 13},
		{"U tv crime, unlisted", "tv", "U", "", "Crime", "", 18},
		{"U tv crime, TV-PG in the US, tier 16", "tv", "U", "TV-PG", "Crime", "16", 16},
		{"U tv crime, TV-14 in the US, tier 18", "tv", "U", "TV-14", "Crime", "18", 18},
		{"U film, unlisted", "movie", "U", "", "Comedy", "", 0},
		{"U film, tier 13", "movie", "U", "", "Comedy", "13", 13},
		{"U film, PG in the US, tier 18", "movie", "U", "PG", "Comedy", "18", 18},
		{"U film, R in the US, tier 13", "movie", "U", "R", "Comedy", "13", 18},
		{"U film, PG-13 in the US, tier all", "movie", "U", "PG-13", "Comedy", "all", 13},
		{"U/A 16+ film, tier all", "movie", "U/A 16+", "", "Comedy", "all", 16},
		{"A film, tier all", "movie", "A", "", "Comedy", "all", 18},
		{"unknown cert, tier 13", "movie", "NR", "", "Comedy", "13", 13},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			title := model.Title{ID: "x", Kind: tt.kind, Certification: tt.in, CertUS: tt.us, Genres: []string{tt.genre}}
			tiers := map[string]config.AgeTier{}
			if tt.tier != "" {
				tiers["x"] = config.AgeTier{Tier: tt.tier}
			}
			if got := effectiveAge(title, tiers); got != tt.want {
				t.Errorf("effectiveAge = %d, want %d", got, tt.want)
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
	rated.Certification, rated.CertUS = "U", "TV-PG"
	st.Upsert(rated)
	blocked := title("tmdb:tv:39340", "tv", "2 Broke Girls", 300, "Comedy")
	blocked.Certification = "U"
	st.Upsert(blocked)

	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	cat := BuildCatalog(st, Stats{}, "IN", time.Unix(1_790_000_000, 0), 8, 90, cfg.UnsafeIDs, cfg.NotHiddenIDs, cfg.AgeTiers)
	byID := map[string]Item{}
	for _, it := range cat.Items {
		byID[it.ID] = it
	}
	if it := byID["tmdb:tv:20"]; it.Cert != "U" || it.CertUS != "TV-PG" || !it.Safe {
		t.Errorf("want cert U, certUS TV-PG, safe; got %q, %q, %v", it.Cert, it.CertUS, it.Safe)
	}
	if it, ok := byID["tmdb:tv:39340"]; !ok || it.Safe {
		t.Errorf("a title in config.json's unsafeIds should be listed but not safe: listed=%v safe=%v", ok, it.Safe)
	}
}
