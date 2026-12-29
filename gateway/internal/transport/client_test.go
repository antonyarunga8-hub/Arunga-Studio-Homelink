package transport

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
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
	c2.SetPrivateKey(priv)
	if _, err := c2.Heartbeat(context.Background(), protocol.Heartbeat{AgentVersion: "t"}); err != nil {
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
	c.GatewayID = "abc"
	c.SetPrivateKey(priv)
	if _, err := c.Heartbeat(context.Background(), protocol.Heartbeat{AgentVersion: "t"}); err != ErrRevoked {
		t.Fatalf("want ErrRevoked, got %v", err)
	}
}

func TestRotateKeyProofVerifiesWithNewKey(t *testing.T) {
	oldPub, oldPriv, _ := ed25519.GenerateKey(rand.Reader)
	_, newPriv, _ := ed25519.GenerateKey(rand.Reader)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		ts := r.Header.Get(protocol.HeaderTimestamp)
		msg := protocol.CanonicalString(r.Method, r.URL.RequestURI(), ts, r.Header.Get(protocol.HeaderNonce), body)
		sig, _ := base64.StdEncoding.DecodeString(r.Header.Get(protocol.HeaderSignature))
		if !ed25519.Verify(oldPub, []byte(msg), sig) {
			w.WriteHeader(401)
			return
		}
		var req protocol.KeyRotateRequest
		_ = json.Unmarshal(body, &req)
		np, _ := base64.StdEncoding.DecodeString(req.NewPublicKey)
		proof, _ := base64.StdEncoding.DecodeString(req.Proof)
		if !ed25519.Verify(ed25519.PublicKey(np), []byte(protocol.KeyRotationProofString("abc", req.NewPublicKey, ts)), proof) {
			w.WriteHeader(400)
			_, _ = w.Write([]byte(`{"error":{"code":"invalid_proof","message":"x"}}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true,"keyFingerprint":"f","rotatedAt":"t"}`))
	}))
	defer srv.Close()
	c, _ := New(srv.URL)
	c.GatewayID = "abc"
	c.SetPrivateKey(oldPriv)
	if _, err := c.RotateKey(context.Background(), newPriv); err != nil {
		t.Fatalf("rotation rejected: %v", err)
	}
}

func TestRetryableClassification(t *testing.T) {
	cases := []struct {
		err  error
		want bool
	}{
		{errors.New("dial tcp: connection refused"), true},
		{&APIError{Status: 503}, true},
		{&APIError{Status: 429}, true},
		{&APIError{Status: 401, Code: "clock_skew"}, true},
		{&APIError{Status: 400, Code: "invalid_request"}, false},
		{ErrRevoked, false},
	}
	for _, c := range cases {
		if got := Retryable(c.err); got != c.want {
			t.Errorf("Retryable(%v) = %v, want %v", c.err, got, c.want)
		}
	}
	if SendCmdIDValid := validID("../../etc"); SendCmdIDValid {
		t.Fatal("path-like command id accepted")
	}
}

func TestNeverFollowsRedirects(t *testing.T) {
	reached := false
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))
	defer other.Close()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL, http.StatusTemporaryRedirect)
	}))
	defer srv.Close()
	_, priv, _ := ed25519.GenerateKey(rand.Reader)
	c, _ := New(srv.URL)
	c.GatewayID = "abc"
	c.SetPrivateKey(priv)
	err := c.SendTelemetry(context.Background(), protocol.Telemetry{})
	if err == nil || reached {
		t.Fatalf("redirect followed: err=%v reached=%v", err, reached)
	}
	if !Retryable(err) {
		t.Fatal("a captive-portal redirect must keep the report for later")
	}
}
