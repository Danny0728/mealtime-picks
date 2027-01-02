// Package config loads the fetcher's JSON configuration and secrets.
package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

type Budgets struct {
	TMDBPoolPagesPerLanguage int `json:"tmdbPoolPagesPerLanguage"`
	// Beyond the home languages: subtitles are fine for the right title.
	WorldPoolPages           int `json:"worldPoolPages"`  // most-voted, any language
	KoreanPoolPages          int `json:"koreanPoolPages"` // K-dramas and Korean films
	AnimePoolPages           int `json:"animePoolPages"`  // Japanese animation
	TMDBSearchResolves       int `json:"tmdbSearchResolves"`
	TMDBDetails              int `json:"tmdbDetails"`
	RedditQueries            int `json:"redditQueries"`
	RedditThreadsPerQuery    int `json:"redditThreadsPerQuery"`
	RedditTrustedSubSearches int `json:"redditTrustedSubSearches"`
	YouTubeSearches          int `json:"youtubeSearches"`
	YouTubeCommentPages      int `json:"youtubeCommentPages"`
	InstagramHashtagsPer7d   int `json:"instagramUniqueHashtagsPer7Days"`
}

type Channel struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	FamilySafe bool     `json:"familySafe"`
	Moods      []string `json:"moods"`
}

type YouTube struct {
	WatchableQueries      []string `json:"watchableQueries"`
	RecommendationQueries []string `json:"recommendationQueries"`
	// Searched for uploads from the last RecentDays only; videos with fewer
	// than RecentMinViews are left out.
	RecentQueries   []string  `json:"recentQueries"`
	RecentDays      int       `json:"recentDays"`
	RecentMinViews  int64     `json:"recentMinViews"`
	CuratedChannels []Channel `json:"curatedChannels"`
	MinDurationMin  int       `json:"minDurationMin"`
	MaxDurationMin  int       `json:"maxDurationMin"`
}

type Instagram struct {
	Enabled       bool     `json:"enabled"`
	GraphVersion  string   `json:"graphVersion"`
	CoreHashtags  []string `json:"coreHashtags"`
	RotatingSlots int      `json:"rotatingSlots"`
}

type Config struct {
	Region           string    `json:"region"`
	Languages        []string  `json:"languages"`
	Budgets          Budgets   `json:"budgets"`
	DiscoveryPhrases []string  `json:"discoveryPhrases"`
	SeedQueries      []string  `json:"seedQueries"`
	YouTube          YouTube   `json:"youtube"`
	Instagram        Instagram `json:"instagram"`
	// Titles that are never family-safe, whatever their certificate says.
	UnsafeIDs []string `json:"unsafeIds"`
	// Well-known titles that are never a hidden gem, whatever their votes say.
	NotHiddenIDs []string `json:"notHiddenIds"`
	// Reviewed ages for titles without a certificate, by title id. Kept in
	// age_tiers.json beside the config file.
	AgeTiers map[string]AgeTier `json:"-"`
}

// AgeTier is "all" (any age), "13", "16" or "18", with the reason it was chosen.
type AgeTier struct {
	Tier   string `json:"tier"`
	Reason string `json:"reason"`
}

// Secrets come from environment variables (GitHub Actions secrets).
// Every source is optional: a missing key just skips that source.
type Secrets struct {
	TMDBToken          string // TMDB v4 read access token
	RedditClientID     string
	RedditClientSecret string
	RedditUserAgent    string
	YouTubeKey         string
	InstagramToken     string
	InstagramUserID    string
}

func Load(path string) (Config, error) {
	var c Config
	b, err := os.ReadFile(path)
	if err != nil {
		return c, fmt.Errorf("read config: %w", err)
	}
	if err := json.Unmarshal(b, &c); err != nil {
		return c, fmt.Errorf("parse config: %w", err)
	}
	if c.Region == "" {
		c.Region = "IN"
	}
	tiers := filepath.Join(filepath.Dir(path), "age_tiers.json")
	if b, err = os.ReadFile(tiers); err != nil {
		return c, fmt.Errorf("read age tiers: %w", err)
	}
	if err := json.Unmarshal(b, &c.AgeTiers); err != nil {
		return c, fmt.Errorf("parse age tiers: %w", err)
	}
	return c, nil
}

func LoadSecrets() Secrets {
	// A pasted secret often ends in a newline, which would defeat redaction.
	env := func(name string) string { return strings.TrimSpace(os.Getenv(name)) }
	ua := env("REDDIT_USER_AGENT")
	if ua == "" {
		ua = "mealtime-picks/0.1 (family recommender; contact via GitHub)"
	}
	return Secrets{
		TMDBToken:          env("TMDB_TOKEN"),
		RedditClientID:     env("REDDIT_CLIENT_ID"),
		RedditClientSecret: env("REDDIT_CLIENT_SECRET"),
		RedditUserAgent:    ua,
		YouTubeKey:         env("YOUTUBE_API_KEY"),
		InstagramToken:     env("INSTAGRAM_TOKEN"),
		InstagramUserID:    env("INSTAGRAM_USER_ID"),
	}
}
