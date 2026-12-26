package pipeline

import (
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"strings"
)

// SourceStats is how one community source did in a run.
type SourceStats struct {
	Status   string `json:"status"`
	Threads  int    `json:"threads"`
	Comments int    `json:"comments"`
	Errors   int    `json:"errors"`
	// For logs and the run summary only: the catalog is public.
	LastError string `json:"-"`
}

const (
	statusDisabled = "disabled" // switched off in config
	statusSkipped  = "skipped"  // credentials missing
	statusFailed   = "failed"   // no comments, and at least one request error
	statusNoNew    = "no_new"   // no comments and no errors
	statusOK       = "ok"
)

var sourceNames = []string{"reddit", "youtube", "instagram"}

func sourceStatus(enabled, creds bool, comments, errs int) string {
	switch {
	case !enabled:
		return statusDisabled
	case !creds:
		return statusSkipped
	case comments > 0:
		return statusOK
	case errs > 0:
		return statusFailed
	}
	return statusNoNew
}

// Broken reports that no community source worked. An offline run never is.
func Broken(s Stats, offline bool) bool {
	if offline {
		return false
	}
	for _, src := range s.Sources {
		if src.Status == statusOK || src.Status == statusNoNew {
			return false
		}
	}
	return true
}

// Report tells GitHub Actions how the sources did: annotations on w, a table in
// the step summary and the "signal" step output. Each is written only when the
// environment asks for it.
func Report(w io.Writer, s Stats, items []Item, offline bool, getenv func(string) string) error {
	broken := Broken(s, offline)
	if getenv("GITHUB_ACTIONS") == "true" {
		if broken {
			fmt.Fprintln(w, "::error::Community signal is broken: no source worked")
		}
		for _, name := range sourceNames {
			switch status := s.Sources[name].Status; status {
			case statusSkipped, statusFailed, statusNoNew:
				fmt.Fprintf(w, "::warning::%s: %s\n", name, status)
			}
		}
	}
	if path := getenv("GITHUB_STEP_SUMMARY"); path != "" {
		if err := appendFile(path, summary(s, items)); err != nil {
			return err
		}
	}
	if path := getenv("GITHUB_OUTPUT"); path != "" {
		signal := "ok"
		if broken {
			signal = "broken"
		}
		return appendFile(path, "signal="+signal+"\n")
	}
	return nil
}

func summary(s Stats, items []Item) string {
	var b strings.Builder
	b.WriteString("## Community sources\n\n| Source | Status | Threads | Comments | Errors | Last error |\n|---|---|---|---|---|---|\n")
	for _, name := range sourceNames {
		src := s.Sources[name]
		// One table row per source, whatever the error body contains.
		last := strings.ReplaceAll(strings.Join(strings.Fields(src.LastError), " "), "|", `\|`)
		fmt.Fprintf(&b, "| %s | %s | %d | %d | %d | %s |\n", name, src.Status, src.Threads, src.Comments, src.Errors, last)
	}
	langs := map[string]int{}
	for _, it := range items {
		lang := it.Lang
		if lang == "" {
			lang = "unknown"
		}
		langs[lang]++
	}
	b.WriteString("\n## Titles per language\n\n| Language | Titles |\n|---|---|\n")
	for _, l := range slices.Sorted(maps.Keys(langs)) {
		fmt.Fprintf(&b, "| %s | %d |\n", l, langs[l])
	}
	return b.String()
}

func appendFile(path, text string) error {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	_, err = f.WriteString(text)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return err
}
