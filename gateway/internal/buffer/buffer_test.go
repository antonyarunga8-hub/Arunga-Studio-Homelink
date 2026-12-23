package buffer

import (
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestBoundedByCountDropsOldest(t *testing.T) {
	q, _ := New(t.TempDir())
	q.MaxItems = 3
	for i := 0; i < 5; i++ {
		if err := q.Push([]byte(fmt.Sprintf(`{"n":%d}`, i))); err != nil {
			t.Fatal(err)
		}
	}
	if q.Len() != 3 {
		t.Fatalf("len = %d", q.Len())
	}
	var got []string
	_, err := q.Drain(func(b []byte) error { got = append(got, string(b)); return nil }, func(error) bool { return true }, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 || got[0] != `{"n":2}` || got[2] != `{"n":4}` {
		t.Fatalf("order/eviction wrong: %v", got)
	}
}

func TestBoundedByBytesAndAge(t *testing.T) {
	q, _ := New(t.TempDir())
	q.MaxBytes = 25
	for i := 0; i < 4; i++ {
		_ = q.Push([]byte("0123456789")) // 10 bytes each
	}
	if q.Len() != 2 {
		t.Fatalf("byte bound: len = %d", q.Len())
	}
	now := time.Now()
	q.Now = func() time.Time { return now.Add(24 * time.Hour) }
	q.MaxBytes = 1 << 20
	_ = q.Push([]byte("fresh"))
	if q.Len() != 1 {
		t.Fatalf("age bound: len = %d", q.Len())
	}
}

func TestDrainStopsOnRetryableAndDropsRejected(t *testing.T) {
	q, _ := New(t.TempDir())
	_ = q.Push([]byte("a"))
	_ = q.Push([]byte("b"))
	_ = q.Push([]byte("c"))
	retry := errors.New("offline")
	reject := errors.New("rejected")
	calls := 0
	sent, err := q.Drain(func(b []byte) error {
		calls++
		switch string(b) {
		case "a":
			return reject
		case "b":
			return retry
		}
		return nil
	}, func(e error) bool { return e == retry }, 10)
	if !errors.Is(err, retry) || sent != 0 || calls != 2 {
		t.Fatalf("sent=%d calls=%d err=%v", sent, calls, err)
	}
	if q.Len() != 2 {
		t.Fatalf("rejected report should be dropped, retryable kept: len=%d", q.Len())
	}
}

func TestSurvivesReopen(t *testing.T) {
	dir := t.TempDir()
	q, _ := New(dir)
	_ = q.Push([]byte("x"))
	q2, _ := New(dir)
	if q2.Len() != 1 {
		t.Fatal("buffer not persisted across restart")
	}
}
