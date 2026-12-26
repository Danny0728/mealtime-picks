package pipeline

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mealtime/fetcher/internal/config"
	"mealtime/fetcher/internal/discover"
	"mealtime/fetcher/internal/state"
)

func TestSourceStatus(t *testing.T) {
	for _, tc := range []struct {
		enabled, creds   bool
		comments, errors int
		want             string
	}{
		{false, true, 0, 0, "disabled"},
		{false, false, 0, 0, "disabled"},
		{true, false, 0, 0, "skipped"},
		{true, true, 0, 2, "failed"},
		{true, true, 0, 0, "no_new"},
		{true, true, 1, 0, "ok"},
		{true, true, 5, 3, "ok"},
	} {
		if got := sourceStatus(tc.enabled, tc.creds, tc.comments, tc.errors); got != tc.want {
			t.Errorf("sourceStatus(%v, %v, %d, %d) = %q, want %q", tc.enabled, tc.creds, tc.comments, tc.errors, got, tc.want)
		}
	}
}

func sources(reddit, youtube, instagram string) Stats {
	return Stats{Sources: map[string]SourceStats{
		"reddit": {Status: reddit}, "youtube": {Status: youtube}, "instagram": {Status: instagram},
	}}
}

func TestBrokenRun(t *testing.T) {
	for _, tc := range []struct {
		name    string
		stats   Stats
		offline bool
		want    bool
	}{
		{"one source ok", sources("skipped", "ok", "disabled"), false, false},
		{"one source no_new", sources("failed", "no_new", "disabled"), false, false},
		{"all failed or skipped", sources("skipped", "failed", "disabled"), false, true},
		{"all disabled", sources("disabled", "disabled", "disabled"), false, true},
		{"offline is never broken", sources("skipped", "skipped", "disabled"), true, false},
	} {
		if got := Broken(tc.stats, tc.offline); got != tc.want {
			t.Errorf("%s: Broken = %v, want %v", tc.name, got, tc.want)
		}
	}
}

type fakeAPI func(*http.Request) (int, string)

func (f fakeAPI) RoundTrip(r *http.Request) (*http.Response, error) {
	code, body := f(r)
	return &http.Response{StatusCode: code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

// fake swaps the transport every source client falls back to.
func fake(t *testing.T, f fakeAPI) {
	old := http.DefaultTransport
	http.DefaultTransport = f
	t.Cleanup(func() { http.DefaultTransport = old })
}

func runSources(cfg config.Config, sec config.Secrets, st *state.State) Stats {
	return New(cfg, sec, st, &discover.Feedback{}, log.New(io.Discard, "", 0)).Run(context.Background())
}

func youtubeConfig() config.Config {
	return config.Config{
		Budgets: config.Budgets{YouTubeSearches: 4, YouTubeCommentPages: 10},
		YouTube: config.YouTube{
			RecommendationQueries: []string{"must watch"},
			WatchableQueries:      []string{"full documentary"},
			MinDurationMin:        8, MaxDurationMin: 90,
		},
	}
}

const (
	searchHit = `{"items":[{"id":{"videoId":"v1"},"snippet":{"title":"Top 10","channelId":"c1","description":"list"}}]}`
	videoHit  = `{"items":[{"id":"v1","snippet":{"title":"Doc","channelTitle":"C"},"contentDetails":{"duration":"PT20M"}}]}`
)

func youtubeAPI(search, comments int) fakeAPI {
	return func(r *http.Request) (int, string) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/search"):
			return search, searchHit
		case strings.HasSuffix(r.URL.Path, "/videos"):
			return 200, videoHit
		default:
			return comments, `{"items":[]}`
		}
	}
}

func TestYouTubeFailedWhenEverySearchErrors(t *testing.T) {
	fake(t, youtubeAPI(403, 200))
	s := runSources(youtubeConfig(), config.Secrets{YouTubeKey: "k"}, state.New())
	got := s.Sources["youtube"]
	if got.Status != "failed" || got.Errors != 2 || got.LastError == "" {
		t.Errorf("youtube = %+v, want failed with 2 errors", got)
	}
	if s.Sources["reddit"].Status != "skipped" || s.Sources["instagram"].Status != "disabled" {
		t.Errorf("sources = %+v", s.Sources)
	}
}

func TestYouTubeNoNewWhenEveryVideoWasRead(t *testing.T) {
	fake(t, youtubeAPI(200, 200))
	st := state.New()
	st.SeenThreads["youtube:v1"] = 1
	got := runSources(youtubeConfig(), config.Secrets{YouTubeKey: "k"}, st).Sources["youtube"]
	if got.Status != "no_new" || got.Errors != 0 {
		t.Errorf("youtube = %+v, want no_new", got)
	}
}

func TestYouTubeCommentErrorsAreCounted(t *testing.T) {
	fake(t, youtubeAPI(200, 403))
	got := runSources(youtubeConfig(), config.Secrets{YouTubeKey: "k"}, state.New()).Sources["youtube"]
	// Once on the recommendation path, once on the watchable path.
	if got.Status != "failed" || got.Errors != 2 {
		t.Errorf("youtube = %+v, want failed with 2 errors", got)
	}
}

func TestYouTubeOkCountsThreadsAndComments(t *testing.T) {
	fake(t, youtubeAPI(200, 200))
	got := runSources(youtubeConfig(), config.Secrets{YouTubeKey: "k"}, state.New()).Sources["youtube"]
	if got.Status != "ok" || got.Threads == 0 || got.Comments == 0 {
		t.Errorf("youtube = %+v, want ok with threads and comments", got)
	}
}

func TestRedditAndInstagramErrorsAreCounted(t *testing.T) {
	fake(t, func(*http.Request) (int, string) { return 401, "denied" })
	cfg := config.Config{
		SeedQueries: []string{"good shows"},
		Budgets:     config.Budgets{RedditQueries: 1, InstagramHashtagsPer7d: 1},
		Instagram:   config.Instagram{Enabled: true, CoreHashtags: []string{"movies"}},
	}
	sec := config.Secrets{RedditClientID: "i", RedditClientSecret: "s", InstagramToken: "t", InstagramUserID: "u"}
	s := runSources(cfg, sec, state.New())
	for _, name := range []string{"reddit", "instagram"} {
		if got := s.Sources[name]; got.Status != "failed" || got.Errors == 0 {
			t.Errorf("%s = %+v, want failed", name, got)
		}
	}
}

func TestCatalogCarriesSourcesWithoutErrorText(t *testing.T) {
	_, st := world(t)
	stats := sources("failed", "ok", "disabled")
	stats.Sources["reddit"] = SourceStats{Status: "failed", Errors: 3, LastError: "http 401: private detail"}
	b, err := json.Marshal(BuildCatalog(st, stats, "IN", time.Unix(1_790_000_000, 0), 8, 90, nil, nil, nil))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), `"sources":{`) || !strings.Contains(string(b), `"reddit":{"status":"failed","threads":0,"comments":0,"errors":3}`) {
		t.Errorf("stats.sources missing from catalogue: %s", b)
	}
	if strings.Contains(string(b), "private detail") {
		t.Error("catalogue must not carry error text")
	}
}

func report(t *testing.T, stats Stats, offline bool, env map[string]string) string {
	t.Helper()
	var out strings.Builder
	items := []Item{{Lang: "hi"}, {Lang: "hi"}, {Lang: "mr"}, {}}
	if err := Report(&out, stats, items, offline, func(k string) string { return env[k] }); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestReportWritesSummaryOutputAndAnnotations(t *testing.T) {
	dir := t.TempDir()
	env := map[string]string{
		"GITHUB_ACTIONS":      "true",
		"GITHUB_STEP_SUMMARY": filepath.Join(dir, "summary.md"),
		"GITHUB_OUTPUT":       filepath.Join(dir, "output"),
	}
	stats := sources("skipped", "failed", "disabled")
	stats.Sources["youtube"] = SourceStats{Status: "failed", Errors: 2, LastError: "http 403: {\n \"a|b\"\n}"}
	out := report(t, stats, false, env)

	for _, want := range []string{"::error::", "::warning::reddit: skipped", "::warning::youtube: failed"} {
		if !strings.Contains(out, want) {
			t.Errorf("annotations lack %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "instagram") {
		t.Errorf("a disabled source needs no warning:\n%s", out)
	}
	summary := read(t, env["GITHUB_STEP_SUMMARY"])
	for _, want := range []string{
		"| Source | Status | Threads | Comments | Errors | Last error |",
		`| youtube | failed | 0 | 0 | 2 | http 403: { "a\|b" } |`,
		"| instagram | disabled |",
		"| hi | 2 |", "| mr | 1 |", "| unknown | 1 |",
	} {
		if !strings.Contains(summary, want) {
			t.Errorf("summary lacks %q:\n%s", want, summary)
		}
	}
	if got := read(t, env["GITHUB_OUTPUT"]); got != "signal=broken\n" {
		t.Errorf("output = %q", got)
	}
}

func TestReportHealthyRun(t *testing.T) {
	env := map[string]string{"GITHUB_ACTIONS": "true", "GITHUB_OUTPUT": filepath.Join(t.TempDir(), "output")}
	out := report(t, sources("no_new", "ok", "disabled"), false, env)
	if strings.Contains(out, "::error::") || !strings.Contains(out, "::warning::reddit: no_new") {
		t.Errorf("annotations:\n%s", out)
	}
	if got := read(t, env["GITHUB_OUTPUT"]); got != "signal=ok\n" {
		t.Errorf("output = %q", got)
	}
}

func TestReportWritesNothingOutsideActions(t *testing.T) {
	dir := t.TempDir()
	t.Chdir(dir)
	if out := report(t, sources("skipped", "failed", "disabled"), false, nil); out != "" {
		t.Errorf("printed %q", out)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("wrote files: %v", files)
	}
}

// permissions collects every "scope: level" under any permissions block.
func permissions(t *testing.T, name string, topOnly bool) map[string]int {
	t.Helper()
	rank := map[string]int{"none": 0, "read": 1, "write": 2}
	got := map[string]int{}
	indent := -1
	for _, line := range strings.Split(read(t, "../../../.github/workflows/"+name), "\n") {
		line, _, _ = strings.Cut(line, "#")
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		n := len(line) - len(strings.TrimLeft(line, " "))
		if indent >= 0 && n > indent {
			scope, level, _ := strings.Cut(trimmed, ":")
			r, ok := rank[strings.TrimSpace(level)]
			if !ok {
				t.Fatalf("%s: unreadable permission %q", name, trimmed)
			}
			got[scope] = max(got[scope], r)
			continue
		}
		indent = -1
		if trimmed == "permissions:" && (!topOnly || n == 0) {
			indent = n
		} else if strings.HasPrefix(trimmed, "permissions:") && !topOnly {
			t.Fatalf("%s: inline permissions not understood: %q", name, trimmed)
		}
	}
	if len(got) == 0 {
		t.Fatalf("%s: no permissions found", name)
	}
	return got
}

// A called workflow can't ask for more than its caller grants: GitHub then
// refuses to start the run at all.
func TestFetchGrantsEverythingDeployAsksFor(t *testing.T) {
	granted := permissions(t, "fetch.yml", true)
	for scope, level := range permissions(t, "deploy.yml", false) {
		if granted[scope] < level {
			t.Errorf("fetch.yml must grant %q at least at deploy.yml's level", scope)
		}
	}
}
