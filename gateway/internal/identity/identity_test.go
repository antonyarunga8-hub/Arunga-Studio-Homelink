package identity

import (
	"os"
	"path/filepath"
	"testing"
)

func TestKeyPersistsAcrossLoadsAndDecommissionRemovesIt(t *testing.T) {
	dir := t.TempDir()
	a, err := LoadOrCreate(dir)
	if err != nil {
		t.Fatal(err)
	}
	b, err := LoadOrCreate(dir)
	if err != nil {
		t.Fatal(err)
	}
	if a.PublicKeyBase64() != b.PublicKeyBase64() {
		t.Fatal("device key changed between loads")
	}
	if len(a.PublicKeyBase64()) != 44 {
		t.Fatalf("public key should be 32 bytes base64 (44 chars), got %d", len(a.PublicKeyBase64()))
	}

	if err := a.SaveRecord(Record{GatewayID: "g1", Kind: "development"}); err != nil {
		t.Fatal(err)
	}
	c, _ := LoadOrCreate(dir)
	if c.Record == nil || c.Record.GatewayID != "g1" {
		t.Fatal("enrollment record not reloaded")
	}

	if err := c.Decommission(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, keyFile)); !os.IsNotExist(err) {
		t.Fatal("private key still present after decommission")
	}
	d, _ := LoadOrCreate(dir)
	if d.PublicKeyBase64() == a.PublicKeyBase64() || d.Record != nil {
		t.Fatal("decommissioned identity was reused")
	}
}

func TestRejectsCorruptKey(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, keyFile), []byte("short"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadOrCreate(dir); err == nil {
		t.Fatal("corrupt key accepted")
	}
}
