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

type Client struct {
	BaseURL    *url.URL
	HTTP       *http.Client
	GatewayID  string
	PrivateKey ed25519.PrivateKey
	Now        func() time.Time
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
	return &Client{
		BaseURL: u,
		HTTP: &http.Client{
			Timeout:   20 * time.Second,
			Transport: &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12}},
		},
		Now: time.Now,
	}, nil
}

func (c *Client) Enroll(ctx context.Context, req protocol.EnrollRequest) (*protocol.EnrollResponse, error) {
	var out protocol.EnrollResponse
	if err := c.do(ctx, "/gateway-api/v1/enroll", req, &out, false); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) Heartbeat(ctx context.Context, hb protocol.Heartbeat) error {
	return c.do(ctx, "/gateway-api/v1/heartbeat", hb, nil, true)
}

func (c *Client) SendTelemetry(ctx context.Context, t protocol.Telemetry) error {
	return c.do(ctx, "/gateway-api/v1/telemetry", t, nil, true)
}

func (c *Client) do(ctx context.Context, path string, payload any, out any, signed bool) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	fullPath := c.BaseURL.Path + path
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL.Scheme+"://"+c.BaseURL.Host+fullPath, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "homelink-gateway-agent")

	if signed {
		if c.GatewayID == "" || c.PrivateKey == nil {
			return errors.New("gateway is not enrolled")
		}
		nonceBytes := make([]byte, 18)
		if _, err := rand.Read(nonceBytes); err != nil {
			return err
		}
		ts := strconv.FormatInt(c.Now().UnixMilli(), 10)
		nonce := base64.RawURLEncoding.EncodeToString(nonceBytes)
		msg := protocol.CanonicalString(http.MethodPost, fullPath, ts, nonce, body)
		sig := ed25519.Sign(c.PrivateKey, []byte(msg))
		req.Header.Set(protocol.HeaderGatewayID, c.GatewayID)
		req.Header.Set(protocol.HeaderTimestamp, ts)
		req.Header.Set(protocol.HeaderNonce, nonce)
		req.Header.Set(protocol.HeaderSignature, base64.StdEncoding.EncodeToString(sig))
	}

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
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
