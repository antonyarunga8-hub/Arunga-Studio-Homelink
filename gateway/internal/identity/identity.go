// Package identity manages the gateway's Ed25519 device key and enrollment
// record. The private key is generated locally, written with 0600
// permissions and never transmitted.
package identity

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

const (
	keyFile    = "device.key"
	recordFile = "enrollment.json"
)

type Record struct {
	GatewayID            string `json:"gatewayId"`
	HouseholdID          string `json:"householdId"`
	APIBaseURL           string `json:"apiBaseUrl"`
	Kind                 string `json:"kind"`
	HeartbeatIntervalSec int    `json:"heartbeatIntervalSec"`
	TelemetryIntervalSec int    `json:"telemetryIntervalSec"`
}

type Identity struct {
	Dir        string
	PrivateKey ed25519.PrivateKey
	Record     *Record
}

// PublicKeyBase64 returns the raw 32-byte public key, standard base64.
func (i *Identity) PublicKeyBase64() string {
	return base64.StdEncoding.EncodeToString(i.PrivateKey.Public().(ed25519.PublicKey))
}

// LoadOrCreate loads the device key from dir, generating one if absent.
func LoadOrCreate(dir string) (*Identity, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create state dir: %w", err)
	}
	keyPath := filepath.Join(dir, keyFile)
	seed, err := os.ReadFile(keyPath)
	switch {
	case errors.Is(err, os.ErrNotExist):
		seed = make([]byte, ed25519.SeedSize)
		if _, err := rand.Read(seed); err != nil {
			return nil, fmt.Errorf("generate key: %w", err)
		}
		if err := os.WriteFile(keyPath, seed, 0o600); err != nil {
			return nil, fmt.Errorf("write key: %w", err)
		}
	case err != nil:
		return nil, fmt.Errorf("read key: %w", err)
	}
	if len(seed) != ed25519.SeedSize {
		return nil, errors.New("device key file is corrupt")
	}
	id := &Identity{Dir: dir, PrivateKey: ed25519.NewKeyFromSeed(seed)}

	data, err := os.ReadFile(filepath.Join(dir, recordFile))
	if err == nil {
		var rec Record
		if err := json.Unmarshal(data, &rec); err != nil {
			return nil, fmt.Errorf("parse enrollment record: %w", err)
		}
		id.Record = &rec
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("read enrollment record: %w", err)
	}
	return id, nil
}

func (i *Identity) SaveRecord(rec Record) error {
	data, err := json.MarshalIndent(rec, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(i.Dir, recordFile), data, 0o600); err != nil {
		return err
	}
	i.Record = &rec
	return nil
}

// Decommission deletes the device key and enrollment record. After this the
// gateway can no longer authenticate and must be enrolled again.
func (i *Identity) Decommission() error {
	for _, f := range []string{keyFile, recordFile} {
		if err := os.Remove(filepath.Join(i.Dir, f)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}
