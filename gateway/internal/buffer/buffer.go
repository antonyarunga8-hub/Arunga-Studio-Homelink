// Package buffer is a bounded on-disk queue for telemetry reports that could
// not be sent (cloud unreachable). Reports are replayed oldest-first when the
// connection returns.
//
// Bounds protect small routers: at most MaxItems files and MaxBytes in total;
// when full, the OLDEST report is dropped. Reports older than MaxAge are
// dropped because the cloud refuses reports older than 24 hours. Each report
// is written atomically, so power loss cannot leave a half-written file.
package buffer

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/identity"
)

type Queue struct {
	Dir      string
	MaxItems int
	MaxBytes int64
	MaxAge   time.Duration
	Now      func() time.Time

	mu  sync.Mutex
	seq int
}

// Defaults suit a router with a few MB of free flash/RAM-backed storage:
// 240 reports ≈ 4 hours at one per minute.
func New(dir string) (*Queue, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	return &Queue{Dir: dir, MaxItems: 240, MaxBytes: 4 << 20, MaxAge: 23 * time.Hour, Now: time.Now}, nil
}

type entry struct {
	name string
	size int64
	at   time.Time
}

func (q *Queue) list() ([]entry, error) {
	des, err := os.ReadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	var out []entry
	for _, d := range des {
		n := d.Name()
		if d.IsDir() || !strings.HasSuffix(n, ".json") || strings.HasPrefix(n, ".tmp") {
			continue
		}
		info, err := d.Info()
		if err != nil {
			continue
		}
		var nanos int64
		var seq int
		if _, err := fmt.Sscanf(n, "%d-%d.json", &nanos, &seq); err != nil {
			_ = os.Remove(filepath.Join(q.Dir, n)) // not ours / corrupt name
			continue
		}
		out = append(out, entry{name: n, size: info.Size(), at: time.Unix(0, nanos)})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].name < out[j].name })
	return out, nil
}

// Push stores one encoded report, evicting the oldest when over the limits.
func (q *Queue) Push(data []byte) error {
	if int64(len(data)) > q.MaxBytes {
		return errors.New("report larger than buffer")
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	q.seq = (q.seq + 1) % 1_000_000
	name := fmt.Sprintf("%020d-%06d.json", q.Now().UnixNano(), q.seq)
	if err := identity.WriteFileAtomic(filepath.Join(q.Dir, name), data, 0o600); err != nil {
		return err
	}
	return q.enforceLocked()
}

func (q *Queue) enforceLocked() error {
	items, err := q.list()
	if err != nil {
		return err
	}
	var total int64
	for _, e := range items {
		total += e.size
	}
	cutoff := q.Now().Add(-q.MaxAge)
	for len(items) > 0 && (len(items) > q.MaxItems || total > q.MaxBytes || items[0].at.Before(cutoff)) {
		_ = os.Remove(filepath.Join(q.Dir, items[0].name))
		total -= items[0].size
		items = items[1:]
	}
	return nil
}

// Len returns the number of buffered reports.
func (q *Queue) Len() int {
	q.mu.Lock()
	defer q.mu.Unlock()
	items, err := q.list()
	if err != nil {
		return 0
	}
	return len(items)
}

// Drain sends buffered reports oldest-first. It stops at the first retryable
// failure (the report stays queued); a report the server permanently rejects
// is dropped so it cannot block the queue.
func (q *Queue) Drain(send func([]byte) error, retryable func(error) bool, max int) (sent int, err error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if err := q.enforceLocked(); err != nil {
		return 0, err
	}
	items, err := q.list()
	if err != nil {
		return 0, err
	}
	for _, e := range items {
		if sent >= max {
			break
		}
		path := filepath.Join(q.Dir, e.name)
		data, rerr := os.ReadFile(path)
		if rerr != nil {
			_ = os.Remove(path)
			continue
		}
		if serr := send(data); serr != nil {
			if retryable(serr) {
				return sent, serr
			}
			_ = os.Remove(path)
			continue
		}
		_ = os.Remove(path)
		sent++
	}
	return sent, nil
}
