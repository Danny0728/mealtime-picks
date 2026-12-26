package config

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"mealtime/fetcher/internal/httpx"
)

func TestLoadSecretsTrimsWhitespace(t *testing.T) {
	for _, name := range []string{
		"TMDB_TOKEN", "REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET", "REDDIT_USER_AGENT",
		"YOUTUBE_API_KEY", "INSTAGRAM_TOKEN", "INSTAGRAM_USER_ID",
	} {
		t.Setenv(name, "fake-"+name+"\n")
	}
	want := Secrets{
		TMDBToken:          "fake-TMDB_TOKEN",
		RedditClientID:     "fake-REDDIT_CLIENT_ID",
		RedditClientSecret: "fake-REDDIT_CLIENT_SECRET",
		RedditUserAgent:    "fake-REDDIT_USER_AGENT",
		YouTubeKey:         "fake-YOUTUBE_API_KEY",
		InstagramToken:     "fake-INSTAGRAM_TOKEN",
		InstagramUserID:    "fake-INSTAGRAM_USER_ID",
	}
	if got := LoadSecrets(); got != want {
		t.Errorf("got %#v\nwant %#v", got, want)
	}
}

func TestLoadSecretsBlankUserAgentUsesDefault(t *testing.T) {
	t.Setenv("REDDIT_USER_AGENT", " \t\n")
	const want = "mealtime-picks/0.1 (family recommender; contact via GitHub)"
	if got := LoadSecrets().RedditUserAgent; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestKeyWithTrailingNewlineIsRedacted(t *testing.T) {
	const key = "fake-youtube-key"
	t.Setenv("YOUTUBE_API_KEY", key+"\n")

	c := httpx.New(0)
	c.Secrets = []string{LoadSecrets().YouTubeKey}
	c.HTTP.Transport = roundTrip(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 403, Body: io.NopCloser(strings.NewReader("api_key:" + key))}, nil
	})
	err := c.Get(context.Background(), "https://example.test/x", nil)
	if err == nil || err.Error() != "http 403: api_key:[redacted]" {
		t.Errorf("want a redacted error, got %v", err)
	}
}
