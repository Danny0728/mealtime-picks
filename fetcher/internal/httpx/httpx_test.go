package httpx

import (
	"context"
	"errors"
	"io"
	"net/http"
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
