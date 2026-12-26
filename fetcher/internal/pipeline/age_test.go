package pipeline

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"mealtime/fetcher/internal/state"
)

// An offline rebuild fetches nothing, so the catalogue keeps the age and the
// counts of the data it was built from.
func TestKeepDataAge(t *testing.T) {
	old := Catalog{
		GeneratedAt: "2026-12-10T17:20:45Z",
		Stats:       Stats{PoolTitles: 900, Threads: 12, Comments: 340, NewMentions: 56, Resolved: 7, YouTubeUnits: 2100},
	}
	existing := filepath.Join(t.TempDir(), "catalog.json")
	if err := WriteJSON(existing, old); err != nil {
		t.Fatal(err)
	}
	missing := filepath.Join(t.TempDir(), "catalog.json")

	now := time.Date(2026, 12, 25, 9, 0, 0, 0, time.UTC)
	run := Stats{Threads: 1}
	fresh := BuildCatalog(state.New(), run, "IN", now, 8, 90, nil, nil, nil)

	for _, tc := range []struct {
		name      string
		path      string
		offline   bool
		wantAt    string
		wantStats Stats
	}{
		{"offline keeps the old age and stats", existing, true, old.GeneratedAt, old.Stats},
		{"normal run sets new ones", existing, false, "2026-12-25T09:00:00Z", run},
		{"offline without a catalogue is a new one", missing, true, "2026-12-25T09:00:00Z", run},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cat := fresh
			if err := KeepDataAge(&cat, tc.path, tc.offline); err != nil {
				t.Fatal(err)
			}
			if cat.GeneratedAt != tc.wantAt || !reflect.DeepEqual(cat.Stats, tc.wantStats) {
				t.Errorf("got %s %+v, want %s %+v", cat.GeneratedAt, cat.Stats, tc.wantAt, tc.wantStats)
			}
		})
	}
}

// A catalogue we cannot read must not be replaced by one that looks new.
func TestKeepDataAgeRejectsUnreadableCatalogue(t *testing.T) {
	path := filepath.Join(t.TempDir(), "catalog.json")
	if err := os.WriteFile(path, []byte("{broken"), 0o644); err != nil {
		t.Fatal(err)
	}
	var cat Catalog
	if err := KeepDataAge(&cat, path, true); err == nil {
		t.Fatal("want an error")
	}
}
