package pipeline

import (
	"encoding/json"
	"os"
	"testing"

	"mealtime/fetcher/internal/config"
)

// The shipped catalogue must already respect the shipped list.
func TestShippedCatalogueHidesNoListedTitle(t *testing.T) {
	cfg, err := config.Load("../../config.json")
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.NotHiddenIDs) == 0 {
		t.Fatal("config.json has no notHiddenIds")
	}
	b, err := os.ReadFile("../../../web/public/catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	var cat Catalog
	if err := json.Unmarshal(b, &cat); err != nil {
		t.Fatal(err)
	}
	listed := map[string]bool{}
	for _, id := range cfg.NotHiddenIDs {
		listed[id] = true
	}
	// Gullak is a real hidden gem: listing it would take the label away.
	if listed["tmdb:tv:90966"] {
		t.Error("Gullak (tmdb:tv:90966) must not be in notHiddenIds")
	}
	for _, it := range cat.Items {
		if it.Hidden && listed[it.ID] {
			t.Errorf("%s (%s) is in notHiddenIds but hidden", it.ID, it.Name)
		}
	}
}
