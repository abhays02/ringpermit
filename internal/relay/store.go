// Package relay implements the consent lifecycle. It does not send phone calls.
package relay

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

var (
	ErrInvalid  = errors.New("invalid input")
	ErrNotFound = errors.New("request not found")
	ErrConflict = errors.New("request conflict")
	ErrCapacity = errors.New("storage capacity reached")
)

const maxRecords = 10000
const maxStateBytes = 32 << 20

type CreateInput struct {
	Title            string `json:"title" jsonschema:"Human-readable title"`
	Description      string `json:"description,omitempty" jsonschema:"Bounded request context"`
	ExpiresInSeconds int    `json:"expires_in_seconds,omitempty" jsonschema:"Time to respond, 5 to 3600 seconds"`
}

type Request struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	Description string     `json:"description,omitempty"`
	State       string     `json:"state"`
	CreatedAt   time.Time  `json:"created_at"`
	ExpiresAt   time.Time  `json:"expires_at"`
	Decision    string     `json:"decision,omitempty"`
	Note        string     `json:"note,omitempty"`
	ResolvedAt  *time.Time `json:"resolved_at,omitempty"`
}

type record struct {
	Request
	Agent       string `json:"agent"`
	KeyDigest   string `json:"key_digest"`
	InputDigest string `json:"input_digest"`
}

type Store struct {
	mu      sync.Mutex
	dir     string
	clock   func() time.Time
	records map[string]record
}

// Open reads a single-replica, on-disk store. Never use multiple server
// processes against one data directory. The directory is owned by the server.
func Open(dir string, clock func() time.Time) (*Store, error) {
	if dir == "" {
		return nil, ErrInvalid
	}
	if clock == nil {
		clock = time.Now
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 || info.Mode().Perm()&0077 != 0 {
		return nil, fmt.Errorf("data directory must be owner-only (0700) and not a symlink")
	}
	s := &Store{dir: dir, clock: clock, records: make(map[string]record)}
	state := filepath.Join(dir, "state.json")
	info, err = os.Lstat(state)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > maxStateBytes {
		return nil, fmt.Errorf("invalid state file")
	}
	bytes, err := os.ReadFile(state)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(bytes, &s.records); err != nil {
		return nil, fmt.Errorf("invalid persisted state: %w", err)
	}
	if s.records == nil || len(s.records) > maxRecords {
		return nil, fmt.Errorf("invalid persisted record count")
	}
	for id, r := range s.records {
		if id != r.ID || id == "" || r.Agent == "" || r.KeyDigest == "" || r.InputDigest == "" {
			return nil, fmt.Errorf("invalid persisted record")
		}
		switch r.State {
		case "pending", "approved", "rejected", "cancelled", "expired":
		default:
			return nil, fmt.Errorf("invalid persisted request state")
		}
	}
	return s, nil
}

func digest(value string) string {
	h := sha256.Sum256([]byte(value))
	return hex.EncodeToString(h[:])
}

func clone(in map[string]record) map[string]record {
	out := make(map[string]record, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func (s *Store) commit(next map[string]record) error {
	body, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if len(body) > maxStateBytes {
		return ErrCapacity
	}
	tmp, err := os.CreateTemp(s.dir, ".ringpermit-state-")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name)
	defer tmp.Close()
	if err = tmp.Chmod(0600); err == nil {
		_, err = tmp.Write(body)
	}
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(name, filepath.Join(s.dir, "state.json")); err != nil {
		return err
	}
	s.records = next
	// Sync directory metadata where supported, after atomic rename.
	if d, e := os.Open(s.dir); e == nil {
		_ = d.Sync()
		_ = d.Close()
	}
	return nil
}

func normalized(in CreateInput) (CreateInput, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Description = strings.TrimSpace(in.Description)
	if in.ExpiresInSeconds == 0 {
		in.ExpiresInSeconds = 120
	}
	if in.Title == "" || len(in.Title) > 160 || len(in.Description) > 2048 || !utf8.ValidString(in.Title) || !utf8.ValidString(in.Description) || in.ExpiresInSeconds < 5 || in.ExpiresInSeconds > 3600 {
		return in, ErrInvalid
	}
	return in, nil
}

func (s *Store) expireLocked(now time.Time) error {
	var next map[string]record
	for id, r := range s.records {
		if r.State == "pending" && !now.Before(r.ExpiresAt) {
			if next == nil {
				next = clone(s.records)
			}
			r.State = "expired"
			at := now
			r.ResolvedAt = &at
			next[id] = r
		}
	}
	if next != nil {
		return s.commit(next)
	}
	return nil
}

// Create persists each request before acknowledging it. An identical
// idempotency key plus payload returns the existing request.
func (s *Store) Create(agent, key string, in CreateInput) (Request, error) {
	in, err := normalized(in)
	if err != nil {
		return Request{}, err
	}
	if agent == "" || len(key) == 0 || len(key) > 128 || strings.ContainsAny(key, "\r\n") {
		return Request{}, ErrInvalid
	}
	body, err := json.Marshal(in)
	if err != nil {
		return Request{}, err
	}
	keyDigest, inputDigest := digest(agent+"\x00"+key), digest(string(body))
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.clock().UTC()
	if err = s.expireLocked(now); err != nil {
		return Request{}, err
	}
	for _, r := range s.records {
		if r.Agent == agent && r.KeyDigest == keyDigest {
			if r.InputDigest != inputDigest {
				return Request{}, ErrConflict
			}
			return r.Request, nil
		}
	}
	if len(s.records) >= maxRecords {
		return Request{}, ErrCapacity
	}
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		return Request{}, err
	}
	r := record{Request: Request{ID: hex.EncodeToString(random[:]), Title: in.Title, Description: in.Description, State: "pending", CreatedAt: now, ExpiresAt: now.Add(time.Duration(in.ExpiresInSeconds) * time.Second)}, Agent: agent, KeyDigest: keyDigest, InputDigest: inputDigest}
	next := clone(s.records)
	next[r.ID] = r
	if err = s.commit(next); err != nil {
		return Request{}, err
	}
	return r.Request, nil
}

// Agent can be empty only for authorized owner and internal trusted callers.
func (s *Store) Get(agent, id string) (Request, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.expireLocked(s.clock().UTC()); err != nil {
		return Request{}, err
	}
	r, ok := s.records[id]
	if !ok || (agent != "" && r.Agent != agent) {
		return Request{}, ErrNotFound
	}
	return r.Request, nil
}

func (s *Store) List() ([]Request, error) { return s.listAgent("") }
func (s *Store) listAgent(agent string) ([]Request, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.expireLocked(s.clock().UTC()); err != nil {
		return nil, err
	}
	out := make([]Request, 0, len(s.records))
	for _, r := range s.records {
		if agent == "" || r.Agent == agent {
			out = append(out, r.Request)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}
func (s *Store) Resolve(id, decision, note string) (Request, error) {
	if decision != "approve" && decision != "reject" || len(note) > 512 || !utf8.ValidString(note) {
		return Request{}, ErrInvalid
	}
	state := "approved"
	if decision == "reject" {
		state = "rejected"
	}
	return s.transition("", id, state, decision, note)
}
func (s *Store) Cancel(agent, id string) (Request, error) {
	return s.transition(agent, id, "cancelled", "", "")
}
func (s *Store) transition(agent, id, state, decision, note string) (Request, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.clock().UTC()
	if err := s.expireLocked(now); err != nil {
		return Request{}, err
	}
	r, ok := s.records[id]
	if !ok || (agent != "" && r.Agent != agent) {
		return Request{}, ErrNotFound
	}
	if r.State != "pending" {
		return Request{}, ErrConflict
	}
	r.State = state
	r.Decision = decision
	r.Note = note
	r.ResolvedAt = &now
	next := clone(s.records)
	next[id] = r
	if err := s.commit(next); err != nil {
		return Request{}, err
	}
	return r.Request, nil
}
