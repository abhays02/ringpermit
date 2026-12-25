package relay

import (
	"errors"
	"testing"
	"time"
)

func TestLifecyclePersistenceAndIdempotency(t *testing.T) {
	now := time.Now().UTC()
	dir := t.TempDir() + "/state"
	s, err := Open(dir, func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	req := CreateInput{Title: "Review release", Description: "Staging only", ExpiresInSeconds: 30}
	first, err := s.Create("agent", "key-1", req)
	if err != nil {
		t.Fatal(err)
	}
	repeat, err := s.Create("agent", "key-1", req)
	if err != nil || first.ID != repeat.ID {
		t.Fatalf("repeat: %+v %v", repeat, err)
	}
	req.Description = "different"
	if _, err := s.Create("agent", "key-1", req); !errors.Is(err, ErrConflict) {
		t.Fatalf("conflict: %v", err)
	}
	if _, err := s.Get("other", first.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("isolation: %v", err)
	}
	if _, err := s.Resolve(first.ID, "approve", "reviewed"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Resolve(first.ID, "reject", ""); !errors.Is(err, ErrConflict) {
		t.Fatalf("terminal update: %v", err)
	}
	s2, err := Open(dir, func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	got, err := s2.Get("agent", first.ID)
	if err != nil || got.State != "approved" || got.Decision != "approve" {
		t.Fatalf("after restart: %+v %v", got, err)
	}
}

func TestExpiryNeverApproves(t *testing.T) {
	now := time.Now().UTC()
	s, err := Open(t.TempDir()+"/state", func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	r, err := s.Create("agent", "key", CreateInput{Title: "x", ExpiresInSeconds: 5})
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(6 * time.Second)
	if _, err = s.Resolve(r.ID, "approve", ""); !errors.Is(err, ErrConflict) {
		t.Fatalf("expired approval: %v", err)
	}
	got, err := s.Get("agent", r.ID)
	if err != nil || got.State != "expired" || got.Decision != "" {
		t.Fatalf("expired: %+v %v", got, err)
	}
}

func TestCancelAndValidation(t *testing.T) {
	s, err := Open(t.TempDir()+"/state", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Create("agent", "key", CreateInput{}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("empty: %v", err)
	}
	r, err := s.Create("agent", "key", CreateInput{Title: "ok", ExpiresInSeconds: 20})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Cancel("other", r.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("wrong caller: %v", err)
	}
	got, err := s.Cancel("agent", r.ID)
	if err != nil || got.State != "cancelled" {
		t.Fatalf("cancel: %+v %v", got, err)
	}
	if _, err = s.Resolve(r.ID, "approve", ""); !errors.Is(err, ErrConflict) {
		t.Fatalf("after cancel: %v", err)
	}
}
