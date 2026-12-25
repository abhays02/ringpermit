package relay

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type bearerTransport struct{ token string }

func (b bearerTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	next := r.Clone(r.Context())
	next.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(next)
}

func TestMCPOfficialClientRequestAndStatus(t *testing.T) {
	store, err := Open(t.TempDir()+"/data", nil)
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHandler(store, agentSecret, ownerSecret, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	hs := httptest.NewServer(h)
	defer hs.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c := mcp.NewClient(&mcp.Implementation{Name: "RingPermitIntegration", Version: "0.1"}, nil)
	session, err := c.Connect(ctx, &mcp.StreamableClientTransport{
		Endpoint: hs.URL + "/mcp", HTTPClient: &http.Client{Transport: bearerTransport{agentSecret}}, DisableStandaloneSSE: true, MaxRetries: -1,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	tools, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(tools.Tools) != 4 {
		t.Fatalf("tool count %d", len(tools.Tools))
	}
	advice, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "should_ask_human", Arguments: map[string]any{
		"request_id": "req-policy", "task_id": "deployment-1", "scope": "staging only",
		"proposed_action": "Deploy staging build", "evidence": "Tests passed", "question": "Deploy?",
		"choices": []string{"Approve", "Reject"}, "reason": "authority_required", "urgency": "critical", "deadline_seconds": 60,
	}})
	if err != nil || advice == nil || advice.IsError {
		t.Fatalf("advisory %v %+v", err, advice)
	}
	advisoryBytes, _ := json.Marshal(advice.StructuredContent)
	if !strings.Contains(string(advisoryBytes), `"route":"ask_now"`) || !strings.Contains(string(advisoryBytes), `"advisory_only":true`) {
		t.Fatalf("unsafe advisory output %s", advisoryBytes)
	}
	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "request_approval", Arguments: map[string]any{"idempotency_key": "sdk-test", "title": "Approve rollout?", "expires_in_seconds": 30}})
	if err != nil || result == nil || result.IsError {
		t.Fatalf("call %v %+v", err, result)
	}
	bytes, err := json.Marshal(result.StructuredContent)
	if err != nil {
		t.Fatal(err)
	}
	var req Request
	if err = json.Unmarshal(bytes, &req); err != nil || req.State != "pending" || req.ID == "" {
		t.Fatalf("unexpected response %s %v", bytes, err)
	}
	if _, err = store.Resolve(req.ID, "reject", "not yet"); err != nil {
		t.Fatal(err)
	}
	result, err = session.CallTool(ctx, &mcp.CallToolParams{Name: "get_status", Arguments: map[string]any{"id": req.ID}})
	if err != nil || result == nil || result.IsError {
		t.Fatalf("poll %v %+v", err, result)
	}
	bytes, _ = json.Marshal(result.StructuredContent)
	if err = json.Unmarshal(bytes, &req); err != nil || req.State != "rejected" || req.Decision != "reject" {
		t.Fatalf("unexpected decision %s", bytes)
	}
}

func TestA2AJSONRPCWireAndAgentCard(t *testing.T) {
	store, err := Open(t.TempDir()+"/data", nil)
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHandler(store, agentSecret, ownerSecret, "https://example.invalid", nil)
	if err != nil {
		t.Fatal(err)
	}
	card := httptest.NewRecorder()
	h.ServeHTTP(card, httptest.NewRequest("GET", "/.well-known/agent-card.json", nil))
	if card.Code != 200 || !strings.Contains(card.Body.String(), "https://example.invalid/a2a") || !strings.Contains(card.Body.String(), "agentBearer") {
		t.Fatalf("card %d %s", card.Code, card.Body.String())
	}
	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": &a2a.SendMessageRequest{Message: a2a.NewMessage(a2a.MessageRoleUser, a2a.NewTextPart("Deploy?"))}})
	if err != nil {
		t.Fatal(err)
	}
	call := func(token string) *httptest.ResponseRecorder {
		p := httptest.NewRequest("POST", "/a2a", strings.NewReader(string(body)))
		p.Header.Set("Content-Type", "application/json")
		if token != "" {
			p.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, p)
		return w
	}
	if w := call(""); w.Code != 401 {
		t.Fatalf("unauth %d", w.Code)
	}
	w := call(agentSecret)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "TASK_STATE_INPUT_REQUIRED") {
		t.Fatalf("wire %d %s", w.Code, w.Body.String())
	}
	rows, err := store.List()
	if err != nil || len(rows) != 1 {
		t.Fatalf("store %v %+v", err, rows)
	}
	if _, err = store.Resolve(rows[0].ID, "reject", ""); err != nil {
		t.Fatal(err)
	}
	get, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "GetTask", "params": &a2a.GetTaskRequest{ID: a2a.TaskID(rows[0].ID)}})
	body = get
	w = call(agentSecret)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "TASK_STATE_REJECTED") {
		t.Fatalf("wire decision %d %s", w.Code, w.Body.String())
	}
}
