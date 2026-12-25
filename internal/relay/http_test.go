package relay

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const agentSecret = "agent-secret-aaaaaaaaaaaaaaaaaaaaaaaaaa"
const ownerSecret = "owner-secret-bbbbbbbbbbbbbbbbbbbbbbbbbb"

func TestHTTPApprovalScopes(t *testing.T) {
	s, err := Open(t.TempDir()+"/data", nil)
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHandler(s, agentSecret, ownerSecret, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, token, key, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if key != "" {
			req.Header.Set("Idempotency-Key", key)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		return w
	}
	const requests = "/api/v1/requests"
	payload := `{"title":"Deploy?","description":"Staging","expires_in_seconds":30}`
	if r := call("POST", requests, "", "x", payload); r.Code != 401 {
		t.Fatalf("unauthorized code: %d", r.Code)
	}
	if r := call("POST", requests, ownerSecret, "x", payload); r.Code != 403 {
		t.Fatalf("owner creates: %d", r.Code)
	}
	created := call("POST", requests, agentSecret, "key", payload)
	if created.Code != 201 {
		t.Fatalf("create %d: %s", created.Code, created.Body.String())
	}
	var r Request
	if err = json.Unmarshal(created.Body.Bytes(), &r); err != nil {
		t.Fatal(err)
	}
	if result := call("POST", requests+"/"+r.ID+"/decision", agentSecret, "", `{"decision":"approve"}`); result.Code != 403 {
		t.Fatalf("agent self-approval: %d", result.Code)
	}
	if result := call("GET", requests, agentSecret, "", ""); result.Code != 403 {
		t.Fatalf("agent listing: %d", result.Code)
	}
	if result := call("POST", requests+"/"+r.ID+"/decision", ownerSecret, "", `{"decision":"reject","decision":"approve"}`); result.Code != 400 {
		t.Fatalf("duplicate decision: %d", result.Code)
	}
	if result := call("POST", requests+"/"+r.ID+"/decision", ownerSecret, "", `{"decision":"approve"}`); result.Code != 200 {
		t.Fatalf("owner approval: %d %s", result.Code, result.Body.String())
	}
	if result := call("GET", requests+"/"+r.ID, agentSecret, "", ""); result.Code != 200 || !strings.Contains(result.Body.String(), `"state":"approved"`) {
		t.Fatalf("agent check: %d %s", result.Code, result.Body.String())
	}
	if result := call("POST", requests, agentSecret, "key2", `{"title":"x","unknown":true}`); result.Code != 400 {
		t.Fatalf("unknown field: %d", result.Code)
	}
	if result := call("GET", "/healthz", "", "", ""); result.Code != http.StatusOK {
		t.Fatalf("health: %d", result.Code)
	}
}
