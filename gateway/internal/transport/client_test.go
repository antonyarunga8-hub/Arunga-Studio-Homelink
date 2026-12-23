package transport

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

func TestRejectsPlainHTTPForRemoteHosts(t *testing.T) {
	if _, err := New("http://api.example.com"); err == nil {
		t.Fatal("plain http to a remote host must be refused")
	}
	if _, err := New("http://localhost:4000"); err != nil {
		t.Fatalf("localhost http should be allowed for development: %v", err)
	}
}

func TestSignsRequestsVerifiably(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		msg := protocol.CanonicalString(r.Method, r.URL.RequestURI(), r.Header.Get(protocol.HeaderTimestamp), r.Header.Get(protocol.HeaderNonce), body)
		sig, _ := base64.StdEncoding.DecodeString(r.Header.Get(protocol.HeaderSignature))
		if r.Header.Get(protocol.HeaderGatewayID) != "abc" || !ed25519.Verify(pub, []byte(msg), sig) {
			w.WriteHeader(401)
			_, _ = w.Write([]byte(`{"error":{"code":"unauthorized","message":"bad sig"}}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	c2, _ := New(srv.URL)
	c2.GatewayID = "abc"
	c2.PrivateKey = priv
	if err := c2.Heartbeat(context.Background(), protocol.Heartbeat{AgentVersion: "t"}); err != nil {
		t.Fatalf("signed heartbeat rejected: %v", err)
	}
}

func TestMapsRevocation(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(401)
		_, _ = w.Write([]byte(`{"error":{"code":"gateway_revoked","message":"removed"}}`))
	}))
	defer srv.Close()
	_, priv, _ := ed25519.GenerateKey(rand.Reader)
	c, _ := New(srv.URL)
	c.GatewayID, c.PrivateKey = "abc", priv
	if err := c.Heartbeat(context.Background(), protocol.Heartbeat{AgentVersion: "t"}); err != ErrRevoked {
		t.Fatalf("want ErrRevoked, got %v", err)
	}
}
