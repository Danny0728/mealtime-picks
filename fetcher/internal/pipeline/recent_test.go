package pipeline

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/model"
	"mealtime/fetcher/internal/state"
)

func recentConfig() config.Config {
	cfg := youtubeConfig()
	cfg.YouTube.RecommendationQueries, cfg.YouTube.WatchableQueries = nil, nil
	cfg.YouTube.RecentQueries = []string{"stand up comedy hindi"}
	cfg.YouTube.RecentDays, cfg.YouTube.RecentMinViews = 14, 5000
	return cfg
}

// recentAPI finds two new videos and knows one saved earlier; after gets the
// date the search was limited to.
func recentAPI(after *string) fakeAPI {
	video := func(id, views string) string {
		return `{"id":"` + id + `","snippet":{"title":"Set","channelTitle":"C","publishedAt":"2026-12-28T10:00:00Z"},"contentDetails":{"duration":"PT20M"},"statistics":{"viewCount":"` + views + `"}}`
	}
	return func(r *http.Request) (int, string) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/search"):
			*after = r.URL.Query().Get("publishedAfter")
			return 200, `{"items":[{"id":{"videoId":"big"}},{"id":{"videoId":"tiny"}}]}`
		case strings.HasSuffix(r.URL.Path, "/videos"):
			if r.URL.Query().Get("id") == "old" {
				return 200, `{"items":[` + video("old", "900") + `]}`
			}
			return 200, `{"items":[` + video("big", "80000") + `,` + video("tiny", "12") + `]}`
		}
		return 200, `{"items":[]}`
	}
}

func TestRecentSearchKeepsNewVideosPeopleWatch(t *testing.T) {
	var after string
	fake(t, recentAPI(&after))
	st := state.New()
	st.Upsert(model.Title{ID: "yt:old", Kind: "youtube", Runtime: 20, ChannelSafe: true, ChannelMoods: []string{"sports"}, DetailsLoaded: true})
	s := runSources(recentConfig(), config.Secrets{YouTubeKey: "k"}, st)

	at, err := time.Parse(time.RFC3339, after)
	if err != nil {
		t.Fatalf("publishedAfter = %q: %v", after, err)
	}
	if d := time.Since(at); d < 13*24*time.Hour || d > 15*24*time.Hour {
		t.Errorf("searched the last %s, want 14 days", d)
	}
	if st.Titles["yt:tiny"] != nil {
		t.Error("a new video with 12 views was kept")
	}
	big := st.Titles["yt:big"]
	if big == nil || len(big.Title.ChannelMoods) != 1 || big.Title.ChannelMoods[0] != "standup" {
		t.Fatalf("big = %+v, want it kept as stand-up", big)
	}
	// A saved video gets its date and views, and keeps what we know of its channel.
	old := st.Titles["yt:old"].Title
	if old.PublishedAt == "" || old.ViewCount != 900 || !old.ChannelSafe || len(old.ChannelMoods) != 1 {
		t.Errorf("old = %+v, want it refreshed with its channel facts kept", old)
	}
	cat := BuildCatalog(st, s, "IN", time.Now(), 8, 90, nil, nil, nil)
	for _, it := range cat.Items {
		if it.Published != "2026-12-28" {
			t.Errorf("%s published = %q", it.ID, it.Published)
		}
	}
	if len(cat.Items) != 2 {
		t.Errorf("%d items, want 2", len(cat.Items))
	}
}
