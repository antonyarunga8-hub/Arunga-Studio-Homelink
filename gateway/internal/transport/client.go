// Package transport sends signed, outbound-only HTTPS requests to the
// Home Link cloud. The gateway never listens on a network port.
package transport

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

// ErrRevoked means the cloud has removed this gateway; the agent must stop.
var ErrRevoked = errors.New("gateway has been revoked by its household")

type APIError struct {
	Status  int
	Code    string
	Message string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("api error %d %s: %s", e.Status, e.Code, e.Message)
}

// Retryable reports whether a failed request may succeed later unchanged.
// Network errors, 5xx, 429, redirects (e.g. a captive portal) and clock-skew are retryable; validation errors
// (other 4xx) are not, so the agent never retries a report the server rejected.
func Retryable(err error) bool {
	if err == nil || errors.Is(err, ErrRevoked) {
		return false
	}
	var api *APIError
	if errors.As(err, &api) {
		return api.Status >= 500 || (api.Status >= 300 && api.Status < 400) || api.Status == 429 || api.Code == "clock_skew" || api.Code == "replay"
	}
	return true
}

// IsSignatureRejected reports a 401 caused by the key, used to recover an
// interrupted key rotation.
func IsSignatureRejected(err error) bool {
	var api *APIError
	return errors.As(err, &api) && api.Status == 401 && api.Code == "unauthorized"
}

type Client struct {
	BaseURL   *url.URL
	HTTP      *http.Client
	GatewayID string
	Now       func() time.Time

	mu         sync.RWMutex
	privateKey ed25519.PrivateKey
}

// New validates the base URL. Plain HTTP is only allowed for loopback
// development servers.
func New(baseURL string) (*Client, error) {
	u, err := url.Parse(strings.TrimRight(baseURL, "/"))
	if err != nil {
		return nil, fmt.Errorf("invalid API URL: %w", err)
	}
	if u.Scheme != "https" {
		host := u.Hostname()
		if u.Scheme != "http" || (host != "localhost" && host != "127.0.0.1" && host != "::1") {
			return nil, errors.New("API URL must use https (plain http is allowed only for localhost development)")
		}
	}
	if u.Host == "" {
		return nil, errors.New("API URL must include a host")
	}
	return &Client{
		BaseURL: u,
		HTTP: &http.Client{
			Timeout: 20 * time.Second,
			// The API never redirects. Following one would send signed device data elsewhere.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
			Transport: &http.Transport{
				TLSClientConfig:     &tls.Config{MinVersion: tls.VersionTLS12},
				MaxIdleConns:        2,
				IdleConnTimeout:     90 * time.Second,
				TLSHandshakeTimeout: 10 * time.Second,
			},
		},
		Now: time.Now,
	}, nil
}

func (c *Client) SetPrivateKey(k ed25519.PrivateKey) {
	c.mu.Lock()
	c.privateKey = k
	c.mu.Unlock()
}

func (c *Client) key() ed25519.PrivateKey {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.privateKey
}

func (c *Client) Enroll(ctx context.Context, req protocol.EnrollRequest) (*protocol.EnrollResponse, error) {
	var out protocol.EnrollResponse
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	if err := c.send(ctx, "/gateway-api/v1/enroll", body, nil, "", &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) Heartbeat(ctx context.Context, hb protocol.Heartbeat) (*protocol.HeartbeatResponse, error) {
	var out protocol.HeartbeatResponse
	if err := c.signedJSON(ctx, "/gateway-api/v1/heartbeat", hb, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) SendTelemetry(ctx context.Context, t protocol.Telemetry) error {
	return c.signedJSON(ctx, "/gateway-api/v1/telemetry", t, nil)
}

// SendRawTelemetry sends an already-encoded (buffered) report unchanged.
func (c *Client) SendRawTelemetry(ctx context.Context, body []byte) error {
	return c.signedRaw(ctx, "/gateway-api/v1/telemetry", body, "", nil)
}

func (c *Client) PollCommands(ctx context.Context) (*protocol.CommandPollResponse, error) {
	var out protocol.CommandPollResponse
	if err := c.signedJSON(ctx, "/gateway-api/v1/commands/poll", struct{}{}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) SendCommandResult(ctx context.Context, id string, r protocol.CommandResult) error {
	if !validID(id) {
		return errors.New("invalid command id")
	}
	return c.signedJSON(ctx, "/gateway-api/v1/commands/"+id+"/result", r, nil)
}

// RotateKey registers newKey with the cloud. The request is signed with the
// current key; the body carries a proof signed with the new key.
func (c *Client) RotateKey(ctx context.Context, newKey ed25519.PrivateKey) (*protocol.KeyRotateResponse, error) {
	ts := strconv.FormatInt(c.Now().UnixMilli(), 10)
	newPub := base64.StdEncoding.EncodeToString(newKey.Public().(ed25519.PublicKey))
	proof := ed25519.Sign(newKey, []byte(protocol.KeyRotationProofString(c.GatewayID, newPub, ts)))
	body, err := json.Marshal(protocol.KeyRotateRequest{NewPublicKey: newPub, Proof: base64.StdEncoding.EncodeToString(proof)})
	if err != nil {
		return nil, err
	}
	var out protocol.KeyRotateResponse
	if err := c.signedRaw(ctx, "/gateway-api/v1/keys/rotate", body, ts, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func validID(id string) bool {
	if len(id) != 24 {
		return false
	}
	for _, r := range id {
		if !strings.ContainsRune("0123456789abcdef", r) {
			return false
		}
	}
	return true
}

func (c *Client) signedJSON(ctx context.Context, path string, payload any, out any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return c.signedRaw(ctx, path, body, "", out)
}

func (c *Client) signedRaw(ctx context.Context, path string, body []byte, ts string, out any) error {
	key := c.key()
	if c.GatewayID == "" || key == nil {
		return errors.New("gateway is not enrolled")
	}
	if ts == "" {
		ts = strconv.FormatInt(c.Now().UnixMilli(), 10)
	}
	nonceBytes := make([]byte, 18)
	if _, err := rand.Read(nonceBytes); err != nil {
		return err
	}
	nonce := base64.RawURLEncoding.EncodeToString(nonceBytes)
	fullPath := c.BaseURL.Path + path
	msg := protocol.CanonicalString(http.MethodPost, fullPath, ts, nonce, body)
	headers := map[string]string{
		protocol.HeaderGatewayID: c.GatewayID,
		protocol.HeaderTimestamp: ts,
		protocol.HeaderNonce:     nonce,
		protocol.HeaderSignature: base64.StdEncoding.EncodeToString(ed25519.Sign(key, []byte(msg))),
	}
	return c.send(ctx, path, body, headers, fullPath, out)
}

func (c *Client) send(ctx context.Context, path string, body []byte, headers map[string]string, fullPath string, out any) error {
	if fullPath == "" {
		fullPath = c.BaseURL.Path + path
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL.Scheme+"://"+c.BaseURL.Host+fullPath, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "homelink-gateway-agent")
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	// Bounded read: a misbehaving server cannot exhaust gateway memory.
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))

	if resp.StatusCode >= 300 {
		var e struct {
			Error struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.Unmarshal(data, &e)
		if e.Error.Code == "gateway_revoked" {
			return ErrRevoked
		}
		return &APIError{Status: resp.StatusCode, Code: e.Error.Code, Message: e.Error.Message}
	}
	if out != nil {
		return json.Unmarshal(data, out)
	}
	return nil
}
