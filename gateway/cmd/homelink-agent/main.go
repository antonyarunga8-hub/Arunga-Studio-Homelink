// Command homelink-agent is the ArungaStudio Home Link gateway agent.
//
//	homelink-agent enroll   --api URL --code XXXX-XXXX-XXXX --adapter openwrt|linux|development
//	homelink-agent run      [--state DIR]
//	homelink-agent status   [--state DIR]
//	homelink-agent decommission [--state DIR]
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/agent"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/identity"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/transport"
)

func defaultStateDir() string {
	if runtime.GOOS == "linux" {
		return "/etc/homelink"
	}
	return "./state"
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	var err error
	switch os.Args[1] {
	case "enroll":
		err = cmdEnroll(os.Args[2:])
	case "run":
		err = cmdRun(os.Args[2:], log)
	case "status":
		err = cmdStatus(os.Args[2:])
	case "decommission":
		err = cmdDecommission(os.Args[2:])
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `ArungaStudio Home Link gateway agent `+agent.Version+`

Commands:
  enroll        Pair this gateway with a household using a one-time code
  run           Send heartbeats and telemetry (outbound HTTPS only)
  status        Show enrollment state and the device key fingerprint
  decommission  Delete the local device key and enrollment record`)
}

func newAdapter(name string) (adapters.Adapter, error) {
	switch name {
	case "openwrt":
		return adapters.NewOpenWrt(), nil
	case "linux":
		return adapters.NewLinux(nil), nil
	case "development":
		return adapters.NewDevelopment(), nil
	}
	return nil, fmt.Errorf("unknown adapter %q (use openwrt, linux or development)", name)
}

func cmdEnroll(args []string) error {
	fs := flag.NewFlagSet("enroll", flag.ExitOnError)
	api := fs.String("api", "", "Home Link API base URL, e.g. https://api.example.com")
	code := fs.String("code", "", "one-time enrollment code from the Home Link app")
	adapterName := fs.String("adapter", "openwrt", "openwrt | linux | development")
	state := fs.String("state", defaultStateDir(), "state directory (holds the private key)")
	_ = fs.Parse(args)
	if *api == "" || *code == "" {
		return errors.New("--api and --code are required")
	}
	ad, err := newAdapter(*adapterName)
	if err != nil {
		return err
	}
	id, err := identity.LoadOrCreate(*state)
	if err != nil {
		return err
	}
	if id.Record != nil {
		return errors.New("already enrolled; run `decommission` first to re-enroll")
	}
	client, err := transport.New(*api)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	resp, err := client.Enroll(ctx, protocol.EnrollRequest{
		EnrollmentCode: strings.ToUpper(strings.TrimSpace(*code)),
		PublicKey:      id.PublicKeyBase64(),
		Kind:           ad.Kind(),
		AgentVersion:   agent.Version,
		Platform:       runtime.GOOS + "/" + runtime.GOARCH,
		Capabilities:   ad.Capabilities(),
	})
	if err != nil {
		return err
	}
	if err := id.SaveRecord(identity.Record{
		GatewayID:            resp.GatewayID,
		HouseholdID:          resp.HouseholdID,
		APIBaseURL:           *api,
		Kind:                 ad.Kind(),
		HeartbeatIntervalSec: resp.HeartbeatIntervalSec,
		TelemetryIntervalSec: resp.TelemetryIntervalSec,
	}); err != nil {
		return err
	}
	fmt.Printf("Enrolled as gateway %s (%s adapter).\n", resp.GatewayID, ad.Kind())
	if ad.Kind() == "development" {
		fmt.Println("NOTE: development adapter — device data is SIMULATED and labelled as such in Home Link.")
	}
	return nil
}

func cmdRun(args []string, log *slog.Logger) error {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	state := fs.String("state", defaultStateDir(), "state directory")
	_ = fs.Parse(args)
	id, err := identity.LoadOrCreate(*state)
	if err != nil {
		return err
	}
	if id.Record == nil {
		return errors.New("not enrolled; run `enroll` first")
	}
	ad, err := newAdapter(id.Record.Kind)
	if err != nil {
		return err
	}
	client, err := transport.New(id.Record.APIBaseURL)
	if err != nil {
		return err
	}
	client.GatewayID = id.Record.GatewayID
	client.PrivateKey = id.PrivateKey

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	a := &agent.Agent{
		Adapter:           ad,
		Diagnostics:       diagnostics.NewRunner(diagnostics.DefaultConfig()),
		Client:            client,
		Log:               log,
		HeartbeatInterval: time.Duration(max(id.Record.HeartbeatIntervalSec, 15)) * time.Second,
		TelemetryInterval: time.Duration(max(id.Record.TelemetryIntervalSec, 15)) * time.Second,
		Now:               time.Now,
	}
	log.Info("agent started", "gateway", id.Record.GatewayID, "adapter", ad.Kind(), "version", agent.Version)
	return a.Run(ctx)
}

func cmdStatus(args []string) error {
	fs := flag.NewFlagSet("status", flag.ExitOnError)
	state := fs.String("state", defaultStateDir(), "state directory")
	_ = fs.Parse(args)
	id, err := identity.LoadOrCreate(*state)
	if err != nil {
		return err
	}
	fmt.Println("Public key:", id.PublicKeyBase64())
	if id.Record == nil {
		fmt.Println("Enrollment: not enrolled")
		return nil
	}
	fmt.Printf("Enrollment: gateway %s, household %s, adapter %s, API %s\n", id.Record.GatewayID, id.Record.HouseholdID, id.Record.Kind, id.Record.APIBaseURL)
	return nil
}

func cmdDecommission(args []string) error {
	fs := flag.NewFlagSet("decommission", flag.ExitOnError)
	state := fs.String("state", defaultStateDir(), "state directory")
	_ = fs.Parse(args)
	id, err := identity.LoadOrCreate(*state)
	if err != nil {
		return err
	}
	if err := id.Decommission(); err != nil {
		return err
	}
	fmt.Println("Local key and enrollment deleted. Also remove the gateway in the Home Link app to revoke it server-side.")
	return nil
}
