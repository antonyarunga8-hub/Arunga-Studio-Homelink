// Package protocol mirrors the HL1 gateway protocol defined in
// packages/contracts/src/gateway.ts. Field names and validation limits must
// stay in sync with that file.
package protocol

import (
	"crypto/sha256"
	"encoding/hex"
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
	AgentVersion string  `json:"agentVersion"`
	UptimeSec    *uint64 `json:"uptimeSec,omitempty"`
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
}

type Telemetry struct {
	ObservedAt string       `json:"observedAt"`
	Gateway    GatewayStats `json:"gateway"`
	Internet   Internet     `json:"internet"`
	Devices    Devices      `json:"devices"`
}
