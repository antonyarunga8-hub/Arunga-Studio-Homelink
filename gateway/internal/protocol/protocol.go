// Package protocol mirrors the HL1 gateway protocol defined in
// packages/contracts/src/gateway.ts. Field names and validation limits must
// stay in sync with that file.
package protocol

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
)

const Version = "HL1"

const (
	HeaderGatewayID = "X-HL-Gateway-Id"
	HeaderTimestamp = "X-HL-Timestamp"
	HeaderNonce     = "X-HL-Nonce"
	HeaderSignature = "X-HL-Signature"
)

// Data sources. "simulated" is only valid for development gateways.
const (
	SourceMeasured         = "measured"
	SourceReportedByRouter = "reported_by_router"
	SourceSimulated        = "simulated"
)

// CanonicalString builds the exact string that is signed with the device key.
func CanonicalString(method, path, timestamp, nonce string, body []byte) string {
	sum := sha256.Sum256(body)
	return strings.Join([]string{
		Version,
		strings.ToUpper(method),
		path,
		timestamp,
		nonce,
		hex.EncodeToString(sum[:]),
	}, "\n")
}

type EnrollRequest struct {
	EnrollmentCode string   `json:"enrollmentCode"`
	PublicKey      string   `json:"publicKey"`
	Kind           string   `json:"kind"`
	AgentVersion   string   `json:"agentVersion"`
	Platform       string   `json:"platform"`
	Capabilities   []string `json:"capabilities"`
}

type EnrollResponse struct {
	GatewayID            string `json:"gatewayId"`
	HouseholdID          string `json:"householdId"`
	HeartbeatIntervalSec int    `json:"heartbeatIntervalSec"`
	TelemetryIntervalSec int    `json:"telemetryIntervalSec"`
}

type Heartbeat struct {
	AgentVersion    string   `json:"agentVersion"`
	UptimeSec       *uint64  `json:"uptimeSec,omitempty"`
	BufferedReports *int     `json:"bufferedReports,omitempty"`
	Capabilities    []string `json:"capabilities,omitempty"`
}

type HeartbeatResponse struct {
	OK                 bool    `json:"ok"`
	ServerTime         string  `json:"serverTime"`
	PendingCommands    int     `json:"pendingCommands"`
	LatestAgentVersion *string `json:"latestAgentVersion"`
}

// CommandEnvelope is one allowlisted command delivered by the cloud.
// The agent re-validates Type and Params against its own allowlist.
type CommandEnvelope struct {
	ID         string          `json:"id"`
	Type       string          `json:"type"`
	Params     json.RawMessage `json:"params"`
	IssuedAt   string          `json:"issuedAt"`
	ExpiresAt  string          `json:"expiresAt"`
	TimeoutSec int             `json:"timeoutSec"`
}

type CommandPollResponse struct {
	Items []CommandEnvelope `json:"items"`
	// ServerTime lets the agent judge expiry by the cloud's clock (absent from older servers).
	ServerTime string `json:"serverTime"`
}

// CommandResult status is one of succeeded, failed, rejected.
type CommandResult struct {
	Status string `json:"status"`
	Result any    `json:"result,omitempty"`
	Error  string `json:"error,omitempty"`
}

// DiagnosticCheck mirrors diagnosticCheckResultSchema in contracts/commands.ts.
type DiagnosticCheck struct {
	Check         string   `json:"check"`
	Outcome       string   `json:"outcome"` // pass | fail | unsupported
	Target        string   `json:"target,omitempty"`
	LatencyMs     *float64 `json:"latencyMs,omitempty"`
	PacketLossPct *float64 `json:"packetLossPct,omitempty"`
	Detail        string   `json:"detail"`
	MeasuredAt    string   `json:"measuredAt"`
}

type KeyRotateRequest struct {
	NewPublicKey string `json:"newPublicKey"`
	Proof        string `json:"proof"`
}

type KeyRotateResponse struct {
	OK             bool   `json:"ok"`
	KeyFingerprint string `json:"keyFingerprint"`
	RotatedAt      string `json:"rotatedAt"`
}

// KeyRotationProofString is signed with the NEW key to prove possession.
func KeyRotationProofString(gatewayID, newPublicKey, timestamp string) string {
	return strings.Join([]string{"HL1-ROTATE", gatewayID, newPublicKey, timestamp}, "\n")
}

type Probe struct {
	Target    string   `json:"target"`
	OK        bool     `json:"ok"`
	LatencyMs *float64 `json:"latencyMs,omitempty"`
	Error     string   `json:"error,omitempty"`
}

type GatewayStats struct {
	UptimeSec     *uint64  `json:"uptimeSec,omitempty"`
	Load1         *float64 `json:"load1,omitempty"`
	MemoryUsedPct *float64 `json:"memoryUsedPct,omitempty"`
	Source        string   `json:"source"`
}

type Internet struct {
	Reachable       bool     `json:"reachable"`
	DNS             Probe    `json:"dns"`
	Probes          []Probe  `json:"probes"`
	PacketLossPct   float64  `json:"packetLossPct"`
	MedianLatencyMs *float64 `json:"medianLatencyMs,omitempty"`
	Source          string   `json:"source"`
}

type Device struct {
	MAC        string `json:"mac"`
	IPv4       string `json:"ipv4,omitempty"`
	Hostname   string `json:"hostname,omitempty"`
	Connection string `json:"connection"`
	Band       string `json:"band,omitempty"`
	SignalDbm  *int   `json:"signalDbm,omitempty"`
	Online     bool   `json:"online"`
}

type Devices struct {
	Items  []Device `json:"items"`
	Source string   `json:"source"`
	// Available is set to false when the device list could not be read; the
	// cloud then keeps the last known list instead of marking everyone offline.
	Available *bool `json:"available,omitempty"`
}

type Telemetry struct {
	ObservedAt string       `json:"observedAt"`
	Gateway    GatewayStats `json:"gateway"`
	Internet   Internet     `json:"internet"`
	Devices    Devices      `json:"devices"`
}
