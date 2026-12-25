package relay

import (
	"context"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type requestToolInput struct {
	IdempotencyKey   string `json:"idempotency_key" jsonschema:"Unique stable key for retries"`
	Title            string `json:"title" jsonschema:"Short decision request title"`
	Description      string `json:"description,omitempty" jsonschema:"Context visible to the owner"`
	ExpiresInSeconds int    `json:"expires_in_seconds,omitempty" jsonschema:"Seconds until request expires (5-3600)"`
}
type idToolInput struct {
	ID string `json:"id" jsonschema:"Previously returned request ID"`
}

func (s *server) mcp() http.Handler {
	srv := mcp.NewServer(&mcp.Implementation{Name: "RingPermit", Version: "0.1.0"}, nil)
	mcp.AddTool(srv, &mcp.Tool{Name: "should_ask_human", Description: "Evaluate a proposed human interruption. Returns advisory routing only; never confers authority, chooses a decision, or sends a request. Agent-supplied urgency/evidence are unverified."}, func(_ context.Context, _ *mcp.CallToolRequest, in advisoryInput) (*mcp.CallToolResult, advisoryResult, error) {
		return nil, advice(in), nil
	})
	mcp.AddTool(srv, &mcp.Tool{Name: "request_approval", Description: "Create a pending human approval request. It does not place a real phone call. The authorized owner must review and decide; expiry is never approval."}, func(ctx context.Context, _ *mcp.CallToolRequest, in requestToolInput) (*mcp.CallToolResult, Request, error) {
		r, e := s.store.Create("agent", in.IdempotencyKey, CreateInput{Title: in.Title, Description: in.Description, ExpiresInSeconds: in.ExpiresInSeconds})
		return nil, r, publicToolError(e)
	})
	mcp.AddTool(srv, &mcp.Tool{Name: "get_status", Description: "Read the current state of your previously created approval request."}, func(_ context.Context, _ *mcp.CallToolRequest, in idToolInput) (*mcp.CallToolResult, Request, error) {
		r, e := s.store.Get("agent", in.ID)
		return nil, r, publicToolError(e)
	})
	mcp.AddTool(srv, &mcp.Tool{Name: "cancel_request", Description: "Cancel a pending approval request. Cannot revise a terminal decision."}, func(_ context.Context, _ *mcp.CallToolRequest, in idToolInput) (*mcp.CallToolResult, Request, error) {
		r, e := s.store.Cancel("agent", in.ID)
		return nil, r, publicToolError(e)
	})
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return srv }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
}
func publicToolError(e error) error {
	if e == nil {
		return nil
	}
	switch e {
	case ErrInvalid, ErrNotFound, ErrConflict, ErrCapacity:
		return e
	}
	return ErrCapacity
}
