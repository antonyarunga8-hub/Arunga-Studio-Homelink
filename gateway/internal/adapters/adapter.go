// Package adapters is the vendor-independent router interface. Each adapter
// reports only what it can genuinely observe and declares its capabilities;
// nothing is inferred beyond what the source exposes.
package adapters

import (
	"context"
	"regexp"
	"strings"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

type Adapter interface {
	// Kind is the gateway kind sent at enrollment: openwrt, linux or development.
	Kind() string
	Capabilities() []string
	GatewayStats(ctx context.Context) protocol.GatewayStats
	Devices(ctx context.Context) (protocol.Devices, error)
}

// SourceFor returns the data-source label for a gateway kind's device list.
func SourceFor(kind string) string {
	switch kind {
	case "development":
		return protocol.SourceSimulated
	case "openwrt":
		return protocol.SourceReportedByRouter
	}
	return protocol.SourceMeasured
}

var macRe = regexp.MustCompile(`^([0-9a-f]{2}:){5}[0-9a-f]{2}$`)

// NormalizeMAC lowercases and validates a MAC; returns "" if invalid,
// all-zero, broadcast or multicast.
func NormalizeMAC(s string) string {
	m := strings.ToLower(strings.TrimSpace(s))
	if !macRe.MatchString(m) || m == "00:00:00:00:00:00" || m == "ff:ff:ff:ff:ff:ff" {
		return ""
	}
	// Multicast bit set in first octet.
	if b := m[1]; strings.ContainsRune("13579bdf", rune(b)) {
		return ""
	}
	return m
}

var hostnameRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$`)

// SanitizeHostname drops hostnames that are empty, "*" (dnsmasq unknown) or malformed.
func SanitizeHostname(s string) string {
	s = strings.TrimSpace(s)
	if s == "*" || !hostnameRe.MatchString(s) {
		return ""
	}
	return s
}
