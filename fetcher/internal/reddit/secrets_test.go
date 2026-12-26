package reddit

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fakeReddit(t *testing.T, secret string, h http.HandlerFunc) *Client {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	to, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	c := New("fake-id", secret, "test-agent")
	c.http.Interval = 0
	c.http.HTTP.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		r.URL.Scheme, r.URL.Host = to.Scheme, to.Host
		return http.DefaultTransport.RoundTrip(r)
	})
	return c
}

func wantRedacted(t *testing.T, c *Client, secret string) {
	t.Helper()
	_, err := c.Search(context.Background(), "comfort shows", "", 1)
	if err == nil || strings.Contains(err.Error(), secret) || !strings.Contains(err.Error(), "[redacted]") {
		t.Errorf("want a redacted error, got %v", err)
	}
}

func TestAuthErrorsCarryNoClientSecret(t *testing.T) {
	const secret = "fake-reddit-secret"
	c := fakeReddit(t, secret, func(w http.ResponseWriter, r *http.Request) {
		_, got, _ := r.BasicAuth()
		w.WriteHeader(http.StatusForbidden)
		io.WriteString(w, "bad client secret "+got)
	})
	wantRedacted(t, c, secret)
}

func TestAuthErrorsCarryNoBasicCredential(t *testing.T) {
	// base64 of "fake-id:fake-reddit-secret", as sent in the header.
	const credential = "ZmFrZS1pZDpmYWtlLXJlZGRpdC1zZWNyZXQ="
	c := fakeReddit(t, "fake-reddit-secret", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		io.WriteString(w, "bad header "+r.Header.Get("Authorization"))
	})
	wantRedacted(t, c, credential)
}

func TestErrorsCarryNoAccessToken(t *testing.T) {
	const token = "fake-access-token"
	c := fakeReddit(t, "fake-reddit-secret", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/access_token" {
			io.WriteString(w, `{"access_token":"`+token+`","expires_in":3600}`)
			return
		}
		w.WriteHeader(http.StatusForbidden)
		io.WriteString(w, "rejected "+r.Header.Get("Authorization"))
	})
	wantRedacted(t, c, token)
}
