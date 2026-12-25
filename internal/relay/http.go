package relay

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const maxBody = 16 << 10

type roles uint8

const (
	agentRole roles = 1
	ownerRole roles = 2
)

type limiter struct {
	mu     sync.Mutex
	window time.Time
	count  int
}

func (l *limiter) allow(now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.window.IsZero() || now.Sub(l.window) >= time.Minute {
		l.window = now
		l.count = 0
	}
	if l.count >= 120 {
		return false
	}
	l.count++
	return true
}

type server struct {
	store                            *Store
	agentHash, ownerHash             [32]byte
	agentLimit, ownerLimit           limiter
	agentConcurrent, ownerConcurrent chan struct{}
}

func NewHandler(store *Store, agentToken, ownerToken, publicURL string, static http.Handler) (http.Handler, error) {
	if store == nil || len(agentToken) < 32 || len(ownerToken) < 32 || len(agentToken) > 512 || len(ownerToken) > 512 || strings.ContainsAny(agentToken, "\r\n\t ") || strings.ContainsAny(ownerToken, "\r\n\t ") || agentToken == ownerToken {
		return nil, errors.New("distinct owner and agent tokens of 32–512 characters are required")
	}
	s := &server{store: store, agentHash: sha256.Sum256([]byte(agentToken)), ownerHash: sha256.Sum256([]byte(ownerToken)), agentConcurrent: make(chan struct{}, 24), ownerConcurrent: make(chan struct{}, 8)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", health)
	mux.HandleFunc("GET /readyz", health)
	mux.HandleFunc("POST /api/v1/requests", s.require(agentRole, s.create))
	mux.HandleFunc("GET /api/v1/requests", s.require(ownerRole, s.list))
	mux.HandleFunc("GET /api/v1/requests/{id}", s.require(agentRole|ownerRole, s.get))
	mux.HandleFunc("POST /api/v1/requests/{id}/decision", s.require(ownerRole, s.resolve))
	mux.HandleFunc("POST /api/v1/requests/{id}/cancel", s.require(agentRole|ownerRole, s.cancel))
	mcpHandler := s.mcp()
	mux.HandleFunc("/mcp", s.require(agentRole, func(w http.ResponseWriter, r *http.Request, _ roles) { mcpHandler.ServeHTTP(w, r) }))
	if publicURL != "" {
		a2aHandler, card, err := s.a2a(publicURL)
		if err != nil {
			return nil, err
		}
		mux.HandleFunc("POST /a2a", s.require(agentRole, func(w http.ResponseWriter, r *http.Request, _ roles) { a2aHandler.ServeHTTP(w, r) }))
		mux.Handle("GET /.well-known/agent-card.json", card)
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { writeError(w, http.StatusNotFound, "not_found") })
	if static != nil {
		mux.Handle("/", static)
	} else {
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		mux.ServeHTTP(w, r)
	}), nil
}
func health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]string{"status": "ok", "mode": "local-alpha", "phone_delivery": "not_configured"})
}
func (s *server) require(allowed roles, h func(http.ResponseWriter, *http.Request, roles)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		auth := r.Header.Get("Authorization")
		if len(r.Header.Values("Authorization")) != 1 || !strings.HasPrefix(auth, "Bearer ") || len(auth) > 519 {
			w.Header().Set("WWW-Authenticate", `Bearer realm="RingPermit"`)
			writeError(w, 401, "unauthorized")
			return
		}
		hash := sha256.Sum256([]byte(strings.TrimPrefix(auth, "Bearer ")))
		var role roles
		a := subtle.ConstantTimeCompare(hash[:], s.agentHash[:])
		o := subtle.ConstantTimeCompare(hash[:], s.ownerHash[:])
		if a == 1 {
			role = agentRole
		}
		if o == 1 {
			role = ownerRole
		}
		if role == 0 {
			w.Header().Set("WWW-Authenticate", `Bearer realm="RingPermit"`)
			writeError(w, 401, "unauthorized")
			return
		}
		if allowed&role == 0 {
			writeError(w, 403, "forbidden")
			return
		}
		rate := &s.agentLimit
		if role == ownerRole {
			rate = &s.ownerLimit
		}
		if !rate.allow(time.Now()) {
			w.Header().Set("Retry-After", "60")
			writeError(w, 429, "rate_limited")
			return
		}
		gate := s.agentConcurrent
		if role == ownerRole {
			gate = s.ownerConcurrent
		}
		select {
		case gate <- struct{}{}:
			defer func() { <-gate }()
		default:
			writeError(w, 503, "busy")
			return
		}
		// Browser cross-origin requests must not access authenticated APIs.
		if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			writeError(w, 403, "cross_site")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		h(w, r, role)
	}
}
func decode(w http.ResponseWriter, r *http.Request, out any) bool {
	if r.Header.Get("Content-Type") != "application/json" {
		writeError(w, 415, "unsupported_media_type")
		return false
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, 400, "invalid_json")
		return false
	}
	// Reject duplicate names (including case variants) before decoding. The
	// standard library otherwise silently overwrites earlier values.
	check := json.NewDecoder(bytes.NewReader(body))
	first, e := check.Token()
	if e != nil || first != json.Delim('{') {
		writeError(w, 400, "invalid_json")
		return false
	}
	seen := map[string]bool{}
	for check.More() {
		token, e := check.Token()
		key, ok := token.(string)
		key = strings.ToLower(key)
		if e != nil || !ok || seen[key] {
			writeError(w, 400, "invalid_json")
			return false
		}
		seen[key] = true
		var raw json.RawMessage
		if e = check.Decode(&raw); e != nil {
			writeError(w, 400, "invalid_json")
			return false
		}
	}
	if _, e = check.Token(); e != nil {
		writeError(w, 400, "invalid_json")
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(out); err != nil {
		writeError(w, 400, "invalid_json")
		return false
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		writeError(w, 400, "invalid_json")
		return false
	}
	return true
}
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}
func response(w http.ResponseWriter, status int, v any, err error) {
	if err == nil {
		writeJSON(w, status, v)
		return
	}
	switch {
	case errors.Is(err, ErrInvalid):
		writeError(w, 400, "invalid_input")
	case errors.Is(err, ErrNotFound):
		writeError(w, 404, "not_found")
	case errors.Is(err, ErrConflict):
		writeError(w, 409, "conflict")
	case errors.Is(err, ErrCapacity):
		writeError(w, 507, "capacity")
	default:
		writeError(w, 500, "storage_error")
	}
}
func (s *server) create(w http.ResponseWriter, r *http.Request, _ roles) {
	var in CreateInput
	if !decode(w, r, &in) {
		return
	}
	result, err := s.store.Create("agent", r.Header.Get("Idempotency-Key"), in)
	response(w, 201, result, err)
}
func (s *server) list(w http.ResponseWriter, _ *http.Request, _ roles) {
	result, err := s.store.List()
	response(w, 200, result, err)
}
func (s *server) get(w http.ResponseWriter, r *http.Request, role roles) {
	agent := "agent"
	if role == ownerRole {
		agent = ""
	}
	result, err := s.store.Get(agent, r.PathValue("id"))
	response(w, 200, result, err)
}
func (s *server) resolve(w http.ResponseWriter, r *http.Request, _ roles) {
	var input struct {
		Decision string `json:"decision"`
		Note     string `json:"note,omitempty"`
	}
	if !decode(w, r, &input) {
		return
	}
	result, err := s.store.Resolve(r.PathValue("id"), input.Decision, input.Note)
	response(w, 200, result, err)
}
func (s *server) cancel(w http.ResponseWriter, r *http.Request, role roles) {
	agent := "agent"
	if role == ownerRole {
		agent = ""
	}
	result, err := s.store.Cancel(agent, r.PathValue("id"))
	response(w, 200, result, err)
}
