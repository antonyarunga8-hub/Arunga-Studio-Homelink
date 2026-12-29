// Command homelink-agent is the ArungaStudio Home Link gateway agent.
//
//	homelink-agent enroll   --api URL --code XXXX-XXXX-XXXX --adapter openwrt|linux|development
//	homelink-agent run      [--state DIR]
//	homelink-agent status   [--state DIR]
//	homelink-agent rotate-key [--state DIR]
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
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strings"
	"syscall"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/agent"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/buffer"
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
	// Small routers: keep the Go heap modest. Overridable with GOMEMLIMIT.
	if os.Getenv("GOMEMLIMIT") == "" {
		debug.SetMemoryLimit(48 << 20)
	}
	var handler slog.Handler = slog.NewTextHandler(os.Stderr, nil)
	if os.Getenv("HOMELINK_LOG_FORMAT") == "json" {
		handler = slog.NewJSONHandler(os.Stderr, nil)
	}
	log := slog.New(handler)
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
	case "rotate-key":
		err = cmdRotateKey(os.Args[2:], log)
	case "version":
		fmt.Println(agent.Version, runtime.GOOS+"/"+runtime.GOARCH, runtime.Version())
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
  status        Show enrollment state, key and last cloud contact
  rotate-key    Replace the device key now (the cloud must be reachable)
  decommission  Delete the local device key, buffer and enrollment record
  version       Print the agent version

Environment: HOMELINK_LOG_FORMAT=json for JSON logs; GOMEMLIMIT to change the 48 MiB heap target.`)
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
		Capabilities:   (&agent.Agent{Adapter: ad, Buffer: &buffer.Queue{}}).Capabilities(),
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
		KeyCreatedAt:         time.Now().UTC(),
	}); err != nil {
		return err
	}
	fmt.Printf("Enrolled as gateway %s (%s adapter).\n", resp.GatewayID, ad.Kind())
	if ad.Kind() == "development" {
		fmt.Println("NOTE: development adapter — device data is SIMULATED and labelled as such in Home Link.")
	}
	return nil
}

func buildAgent(state string, log *slog.Logger, rotateDays int) (*agent.Agent, error) {
	id, err := identity.LoadOrCreate(state)
	if err != nil {
		return nil, err
	}
	if id.Record == nil {
		return nil, errors.New("not enrolled; run `enroll` first")
	}
	ad, err := newAdapter(id.Record.Kind)
	if err != nil {
		return nil, err
	}
	client, err := transport.New(id.Record.APIBaseURL)
	if err != nil {
		return nil, err
	}
	client.GatewayID = id.Record.GatewayID
	client.SetPrivateKey(id.PrivateKey)
	buf, err := buffer.New(filepath.Join(state, "buffer"))
	if err != nil {
		return nil, err
	}
	a := &agent.Agent{
		Adapter:           ad,
		Diagnostics:       diagnostics.NewRunner(diagnostics.DefaultConfig()),
		Client:            client,
		Buffer:            buf,
		Identity:          id,
		Log:               log,
		HeartbeatInterval: time.Duration(max(id.Record.HeartbeatIntervalSec, 15)) * time.Second,
		TelemetryInterval: time.Duration(max(id.Record.TelemetryIntervalSec, 15)) * time.Second,
		CommandInterval:   30 * time.Second,
		RotateKeyAfter:    time.Duration(rotateDays) * 24 * time.Hour,
		Now:               time.Now,
	}
	a.ReloadConfig = func() error {
		fresh, err := identity.LoadOrCreate(state)
		if err != nil {
			return err
		}
		if fresh.Record == nil {
			return errors.New("enrollment record missing")
		}
		a.HeartbeatInterval = time.Duration(max(fresh.Record.HeartbeatIntervalSec, 15)) * time.Second
		a.TelemetryInterval = time.Duration(max(fresh.Record.TelemetryIntervalSec, 15)) * time.Second
		return nil
	}
	return a, nil
}

func cmdRun(args []string, log *slog.Logger) error {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	state := fs.String("state", defaultStateDir(), "state directory")
	rotateDays := fs.Int("rotate-key-days", 30, "rotate the device key after this many days (0 disables)")
	_ = fs.Parse(args)
	if *rotateDays < 0 || *rotateDays > 365 {
		return errors.New("--rotate-key-days must be between 0 and 365")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	for {
		a, err := buildAgent(*state, log, *rotateDays)
		if err != nil {
			return err
		}
		log.Info("agent started", "gateway", a.Identity.Record.GatewayID, "adapter", a.Adapter.Kind(), "version", agent.Version, "buffered", a.Buffer.Len())
		err = a.Run(ctx)
		if errors.Is(err, agent.ErrRestart) {
			// Soft restart: reload state and adapters in-process. Under procd the
			// service could also simply exit; this keeps monitoring gaps short.
			time.Sleep(2 * time.Second)
			continue
		}
		if err == nil {
			log.Info("agent stopped")
		}
		return err
	}
}

func cmdRotateKey(args []string, log *slog.Logger) error {
	fs := flag.NewFlagSet("rotate-key", flag.ExitOnError)
	state := fs.String("state", defaultStateDir(), "state directory")
	_ = fs.Parse(args)
	a, err := buildAgent(*state, log, 0)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	if err := a.RecoverRotation(ctx); err != nil {
		return err
	}
	if err := a.RotateKey(ctx); err != nil {
		return err
	}
	fmt.Println("Device key rotated. New public key:", identity.PublicKeyBase64(a.Identity.PrivateKey))
	return nil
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
	if !id.Record.KeyCreatedAt.IsZero() {
		fmt.Println("Key created:", id.Record.KeyCreatedAt.Format(time.RFC3339))
	}
	if id.PendingKey != nil {
		fmt.Println("Key rotation: pending confirmation (settled on next run)")
	}
	if data, err := os.ReadFile(filepath.Join(*state, "status.json")); err == nil {
		fmt.Println("Last status:", strings.TrimSpace(string(data)))
	}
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
