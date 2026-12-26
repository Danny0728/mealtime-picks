// Package httpx is a small JSON HTTP client with throttling and retries.
package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Client struct {
	HTTP     *http.Client
	Interval time.Duration // minimum gap between requests
	Headers  map[string]string
	Secrets  []string // values that must never appear in error text

	mu   sync.Mutex
	last time.Time
}

func New(interval time.Duration) *Client {
	return &Client{
		HTTP:     &http.Client{Timeout: 30 * time.Second},
		Interval: interval,
		Headers:  map[string]string{},
	}
}

func (c *Client) wait(ctx context.Context) error {
	c.mu.Lock()
	next := c.last.Add(c.Interval)
	now := time.Now()
	if next.Before(now) {
		next = now
	}
	c.last = next
	c.mu.Unlock()
	select {
	case <-time.After(time.Until(next)):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// StatusError is returned for non-2xx responses after retries.
type StatusError struct {
	Code int
	Body string
}

func (e *StatusError) Error() string { return fmt.Sprintf("http %d: %s", e.Code, e.Body) }

// queryRe matches a query string inside error text. API keys travel there.
var queryRe = regexp.MustCompile(`\?[^\s"'<>]*=[^\s"'<>]*`)

func stripQueries(s string) string { return queryRe.ReplaceAllString(s, "") }

// scrub removes the client's secrets, raw or URL-encoded, and query strings.
func (c *Client) scrub(s string) string {
	var values []string
	for _, v := range c.Secrets {
		if v == "" {
			continue
		}
		values = append(values, v)
		if enc := url.QueryEscape(v); enc != v {
			values = append(values, enc)
		}
	}
	// Longest first, so a secret inside another leaves no remainder.
	slices.SortFunc(values, func(a, b string) int { return len(b) - len(a) })
	for _, v := range values {
		s = strings.ReplaceAll(s, v, "[redacted]")
	}
	return stripQueries(s)
}

// cleanError keeps the cause for errors.Is/As but scrubs its text, so it is
// safe to log and to publish in a run summary.
type cleanError struct {
	cause error
	text  string
}

func (e cleanError) Error() string { return e.text }
func (e cleanError) Unwrap() error { return e.cause }

func (c *Client) clean(err error) error {
	if err == nil {
		return nil
	}
	var ue *url.Error
	if errors.As(err, &ue) {
		ue.URL, _, _ = strings.Cut(ue.URL, "?")
	}
	return cleanError{cause: err, text: c.scrub(err.Error())}
}

// Do sends req (re-created by build on each attempt) and decodes JSON into out.
func (c *Client) Do(ctx context.Context, build func() (*http.Request, error), out any) error {
	return c.clean(c.do(ctx, build, out))
}

func (c *Client) do(ctx context.Context, build func() (*http.Request, error), out any) error {
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		if err := c.wait(ctx); err != nil {
			return err
		}
		req, err := build()
		if err != nil {
			return err
		}
		req = req.WithContext(ctx)
		for k, v := range c.Headers {
			if req.Header.Get(k) == "" {
				req.Header.Set(k, v)
			}
		}
		resp, err := c.HTTP.Do(req)
		if err != nil {
			lastErr = err
			backoff(ctx, attempt, 0)
			continue
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = &StatusError{resp.StatusCode, truncate(c.scrub(string(body)))}
			retry, _ := strconv.Atoi(resp.Header.Get("Retry-After"))
			backoff(ctx, attempt, retry)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode > 299 {
			return &StatusError{resp.StatusCode, truncate(c.scrub(string(body)))}
		}
		if out == nil {
			return nil
		}
		if err := json.Unmarshal(body, out); err != nil {
			return fmt.Errorf("decode %s: %w", req.URL.Path, err)
		}
		return nil
	}
	return lastErr
}

// Get is Do for a plain GET.
func (c *Client) Get(ctx context.Context, url string, out any) error {
	return c.Do(ctx, func() (*http.Request, error) { return http.NewRequest(http.MethodGet, url, nil) }, out)
}

// backoffUnit is a variable so tests don't sleep for real.
var backoffUnit = time.Second

func backoff(ctx context.Context, attempt, retryAfter int) {
	d := time.Duration(1<<attempt) * backoffUnit
	if retryAfter > 0 {
		d = time.Duration(retryAfter) * time.Second
	}
	if d > 60*time.Second {
		d = 60 * time.Second
	}
	select {
	case <-time.After(d):
	case <-ctx.Done():
	}
}

func truncate(s string) string {
	if len(s) > 300 {
		return s[:300] + "…"
	}
	return s
}
