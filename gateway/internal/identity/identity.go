// Package identity manages the gateway's Ed25519 device key and enrollment
// record. The private key is generated locally, written with 0600
// permissions and never transmitted.
//
// Power-loss safety: every file is written to a temporary file, synced and
// renamed into place, so a crash leaves either the old or the new version,
// never a partial file. Key rotation keeps the new key in `device.key.next`
// until the cloud confirms it; if power fails in between, the agent tries
// both keys on start-up and keeps whichever the cloud accepts.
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
	"time"
)

const (
	keyFile        = "device.key"
	pendingKeyFile = "device.key.next"
	recordFile     = "enrollment.json"
)

type Record struct {
	GatewayID            string    `json:"gatewayId"`
	HouseholdID          string    `json:"householdId"`
	APIBaseURL           string    `json:"apiBaseUrl"`
	Kind                 string    `json:"kind"`
	HeartbeatIntervalSec int       `json:"heartbeatIntervalSec"`
	TelemetryIntervalSec int       `json:"telemetryIntervalSec"`
	KeyCreatedAt         time.Time `json:"keyCreatedAt,omitempty"`
}

type Identity struct {
	Dir        string
	PrivateKey ed25519.PrivateKey
	// PendingKey is a rotated key not yet confirmed by the cloud, if any.
	PendingKey ed25519.PrivateKey
	Record     *Record
}

// PublicKeyBase64 returns the raw 32-byte public key, standard base64.
func (i *Identity) PublicKeyBase64() string {
	return PublicKeyBase64(i.PrivateKey)
}

func PublicKeyBase64(k ed25519.PrivateKey) string {
	return base64.StdEncoding.EncodeToString(k.Public().(ed25519.PublicKey))
}

// WriteFileAtomic writes data to path via a synced temporary file and rename.
func WriteFileAtomic(path string, data []byte, perm os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-"+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpName) }
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return err
	}
	if err := os.Chmod(tmpName, perm); err != nil {
		cleanup()
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		cleanup()
		return err
	}
	// Without this a power cut can forget the rename, and with it a new key.
	// Not every platform can sync a directory, so a failure is not fatal.
	if d, err := os.Open(filepath.Dir(path)); err == nil {
		_ = d.Sync()
		_ = d.Close()
	}
	return nil
}

var errCorruptKey = errors.New("device key file is corrupt")

// ErrRemoved means the identity was deleted from disk (decommissioned).
var ErrRemoved = errors.New("the enrollment was removed from this gateway")

func readSeed(path string) (ed25519.PrivateKey, error) {
	seed, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(seed) != ed25519.SeedSize {
		return nil, errCorruptKey
	}
	return ed25519.NewKeyFromSeed(seed), nil
}

func newSeed() ([]byte, error) {
	seed := make([]byte, ed25519.SeedSize)
	if _, err := rand.Read(seed); err != nil {
		return nil, fmt.Errorf("generate key: %w", err)
	}
	return seed, nil
}

// LoadOrCreate loads the device key from dir, generating one if absent.
func LoadOrCreate(dir string) (*Identity, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create state dir: %w", err)
	}
	keyPath := filepath.Join(dir, keyFile)
	key, err := readSeed(keyPath)
	switch {
	case errors.Is(err, os.ErrNotExist):
		seed, err := newSeed()
		if err != nil {
			return nil, err
		}
		if err := WriteFileAtomic(keyPath, seed, 0o600); err != nil {
			return nil, fmt.Errorf("write key: %w", err)
		}
		key = ed25519.NewKeyFromSeed(seed)
	case err != nil:
		return nil, fmt.Errorf("read key: %w", err)
	}
	id := &Identity{Dir: dir, PrivateKey: key}

	if pending, err := readSeed(filepath.Join(dir, pendingKeyFile)); err == nil {
		id.PendingKey = pending
	} else if errors.Is(err, errCorruptKey) {
		// A corrupt pending key can only come from an interrupted write before
		// the cloud saw it; discard it.
		_ = os.Remove(filepath.Join(dir, pendingKeyFile))
	} else if !errors.Is(err, os.ErrNotExist) {
		// It may be the only key the cloud accepts, so never delete one we merely failed to read.
		return nil, fmt.Errorf("read pending key: %w", err)
	}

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

// Removed reports whether another process decommissioned this gateway.
func (i *Identity) Removed() bool {
	if i.Record == nil {
		return false
	}
	_, err := os.Stat(filepath.Join(i.Dir, recordFile))
	return errors.Is(err, os.ErrNotExist)
}

// Reload picks up a key rotated by another process (`homelink-agent rotate-key`
// while the service runs) and reports whether anything changed.
func (i *Identity) Reload() (bool, error) {
	if i.Removed() {
		return false, ErrRemoved // LoadOrCreate would make a fresh key
	}
	fresh, err := LoadOrCreate(i.Dir)
	if err != nil {
		return false, err
	}
	changed := !fresh.PrivateKey.Equal(i.PrivateKey) || (fresh.PendingKey != nil && !fresh.PendingKey.Equal(i.PendingKey))
	i.PrivateKey, i.PendingKey = fresh.PrivateKey, fresh.PendingKey
	if fresh.Record != nil {
		i.Record = fresh.Record
	}
	return changed, nil
}

func (i *Identity) SaveRecord(rec Record) error {
	data, err := json.MarshalIndent(rec, "", "  ")
	if err != nil {
		return err
	}
	if err := WriteFileAtomic(filepath.Join(i.Dir, recordFile), data, 0o600); err != nil {
		return err
	}
	i.Record = &rec
	return nil
}

// BeginRotation creates and persists a pending key (before contacting the cloud).
func (i *Identity) BeginRotation() (ed25519.PrivateKey, error) {
	seed, err := newSeed()
	if err != nil {
		return nil, err
	}
	if err := WriteFileAtomic(filepath.Join(i.Dir, pendingKeyFile), seed, 0o600); err != nil {
		return nil, err
	}
	i.PendingKey = ed25519.NewKeyFromSeed(seed)
	return i.PendingKey, nil
}

// CommitRotation makes the pending key current (after the cloud accepted it).
func (i *Identity) CommitRotation() error {
	if i.PendingKey == nil {
		return errors.New("no pending key")
	}
	if err := os.Rename(filepath.Join(i.Dir, pendingKeyFile), filepath.Join(i.Dir, keyFile)); err != nil {
		return err
	}
	i.PrivateKey = i.PendingKey
	i.PendingKey = nil
	if i.Record != nil {
		rec := *i.Record
		rec.KeyCreatedAt = time.Now().UTC()
		return i.SaveRecord(rec)
	}
	return nil
}

// AbortRotation discards the pending key (the cloud rejected it or still uses the old key).
func (i *Identity) AbortRotation() error {
	i.PendingKey = nil
	err := os.Remove(filepath.Join(i.Dir, pendingKeyFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// Decommission deletes the private key(s) and enrollment record.
func (i *Identity) Decommission() error {
	for _, f := range []string{keyFile, pendingKeyFile, recordFile, "status.json"} {
		if err := os.Remove(filepath.Join(i.Dir, f)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	// Left behind by a power cut in the middle of a write; they can hold key material.
	leftovers, _ := filepath.Glob(filepath.Join(i.Dir, ".tmp-*"))
	for _, f := range leftovers {
		if err := os.Remove(f); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return os.RemoveAll(filepath.Join(i.Dir, "buffer"))
}
