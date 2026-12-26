package httpx

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

const secretURL = "https://example.test/v3/search?part=snippet&key=SECRET"

func TestErrorsCarryNoQueryString(t *testing.T) {
	old := backoffUnit
	backoffUnit = time.Millisecond
	t.Cleanup(func() { backoffUnit = old })

	reply := func(code int, body string, h http.Header) roundTrip {
		return func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: code, Header: h, Body: io.NopCloser(strings.NewReader(body))}, nil
		}
	}
	echo := "bad request: " + secretURL
	for name, tc := range map[string]struct {
		url string
		rt  roundTrip
	}{
		"network error":       {secretURL, func(*http.Request) (*http.Response, error) { return nil, errors.New("connection refused") }},
		"body echoes the url": {secretURL, reply(403, echo, nil)},
		"retried status":      {secretURL, reply(500, echo, nil)},
		"bad redirect":        {secretURL, reply(302, "", http.Header{"Location": {"http://[::1?key=SECRET"}})},
		"unparsable url":      {"https://exa mple.test/x?key=SECRET", reply(200, "", nil)},
	} {
		t.Run(name, func(t *testing.T) {
			c := New(0)
			c.HTTP.Transport = tc.rt
			err := c.Get(context.Background(), tc.url, nil)
			if err == nil {
				t.Fatal("want an error")
			}
			if strings.Contains(err.Error(), "SECRET") {
				t.Errorf("error leaks the key: %v", err)
			}
		})
	}
}

func TestErrorsRedactKnownSecrets(t *testing.T) {
	old := backoffUnit
	backoffUnit = time.Millisecond
	t.Cleanup(func() { backoffUnit = old })

	const encodable = "fake/key+one="
	for name, tc := range map[string]struct {
		secrets []string
		code    int
		body    string
		want    string // the body as it must appear in the error
	}{
		"suspended consumer": {[]string{"SECRET"}, 403,
			"Consumer 'api_key:SECRET' has been suspended",
			"Consumer 'api_key:[redacted]' has been suspended"},
		"retried status": {[]string{"SECRET"}, 500, "bad SECRET", "bad [redacted]"},
		"empty secret":   {[]string{""}, 403, "plain text", "plain text"},
		"url-encoded": {[]string{encodable}, 403,
			"raw " + encodable + " encoded " + url.QueryEscape(encodable),
			"raw [redacted] encoded [redacted]"},
		"two secrets": {[]string{"fake-one", "fake-two"}, 403,
			"fake-one and fake-two", "[redacted] and [redacted]"},
		"one secret inside another": {[]string{"fake", "fake-long"}, 403,
			"got fake-long", "got [redacted]"},
		"secret across the truncation point": {[]string{"SECRETSECRET"}, 403,
			strings.Repeat("a", 294) + "SECRETSECRET",
			strings.Repeat("a", 294) + "[redac…"},
	} {
		t.Run(name, func(t *testing.T) {
			c := New(0)
			c.Secrets = tc.secrets
			c.HTTP.Transport = roundTrip(func(*http.Request) (*http.Response, error) {
				return &http.Response{StatusCode: tc.code, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})
			err := c.Get(context.Background(), "https://example.test/x", nil)
			if want := fmt.Sprintf("http %d: %s", tc.code, tc.want); err == nil || err.Error() != want {
				t.Errorf("got %v\nwant %s", err, want)
			}
		})
	}
}

func TestTransportErrorsRedactKnownSecrets(t *testing.T) {
	old := backoffUnit
	backoffUnit = time.Millisecond
	t.Cleanup(func() { backoffUnit = old })

	cause := errors.New("proxy refused token SECRET")
	c := New(0)
	c.Secrets = []string{"SECRET"}
	c.HTTP.Transport = roundTrip(func(*http.Request) (*http.Response, error) { return nil, cause })
	err := c.Get(context.Background(), "https://example.test/x", nil)
	if err == nil || strings.Contains(err.Error(), "SECRET") || !strings.Contains(err.Error(), "[redacted]") {
		t.Errorf("want a redacted error, got %v", err)
	}
	if !errors.Is(err, cause) {
		t.Errorf("errors.Is lost the cause: %v", err)
	}
}

func TestCleanedErrorsKeepTheirType(t *testing.T) {
	c := New(0)
	c.HTTP.Transport = roundTrip(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 404, Body: io.NopCloser(strings.NewReader("gone"))}, nil
	})
	var se *StatusError
	if err := c.Get(context.Background(), secretURL, nil); !errors.As(err, &se) || se.Code != 404 {
		t.Errorf("want a 404 StatusError, got %v", err)
	}
}
