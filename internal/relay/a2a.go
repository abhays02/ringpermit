package relay

import (
	"context"
	"errors"
	"iter"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2asrv"
)

// a2aRelay maps A2A protocol tasks to the same persistent consent state.
// A2A callers are agents, not owners; they can NEVER make decisions.
type a2aRelay struct{ store *Store }

var _ a2asrv.RequestHandler = (*a2aRelay)(nil)

func (s *server) a2a(base string) (http.Handler, http.Handler, error) {
	u, err := url.Parse(base)
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" && u.Path != "/" || u.RawQuery != "" || u.Fragment != "" {
		return nil, nil, errors.New("RINGPERMIT_PUBLIC_URL must be an origin")
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1")) {
		return nil, nil, errors.New("A2A requires HTTPS, except local loopback")
	}
	base = strings.TrimSuffix(base, "/")
	card := &a2a.AgentCard{
		Name: "RingPermit", Description: "Private, human-controlled approval relay. Phone push delivery is not configured in this alpha. Poll the task for the authorized human decision.",
		SupportedInterfaces: []*a2a.AgentInterface{a2a.NewAgentInterface(base+"/a2a", a2a.TransportProtocolJSONRPC)},
		DefaultInputModes:   []string{"text/plain"}, DefaultOutputModes: []string{"text/plain", "application/json"}, Version: "0.1.0",
		SecuritySchemes:      a2a.NamedSecuritySchemes{"agentBearer": a2a.HTTPAuthSecurityScheme{Scheme: "Bearer", Description: "Configured agent bearer token"}},
		SecurityRequirements: a2a.SecurityRequirementsOptions{{"agentBearer": []string{}}},
		Skills:               []a2a.AgentSkill{{ID: "human_approval", Name: "Human approval", Description: "Send a textual approval request. It remains INPUT_REQUIRED until the separate authenticated owner decides.", Tags: []string{"human-in-the-loop", "approval"}, Examples: []string{"Approve deploying the staging build?"}}},
	}
	return a2asrv.NewJSONRPCHandler(&a2aRelay{store: s.store}), a2asrv.NewStaticAgentCardHandler(card), nil
}
func taskFor(r Request) *a2a.Task {
	state := a2a.TaskStateInputRequired
	message := "Awaiting separate authenticated human decision; no real phone push configured."
	switch r.State {
	case "approved":
		state = a2a.TaskStateCompleted
		message = "The authorized human approved."
	case "rejected":
		state = a2a.TaskStateRejected
		message = "The authorized human rejected; do not proceed."
	case "cancelled":
		state = a2a.TaskStateCanceled
		message = "Cancelled; do not proceed."
	case "expired":
		state = a2a.TaskStateFailed
		message = "Expired without approval; do not proceed."
	}
	at := &r.CreatedAt
	if r.ResolvedAt != nil {
		at = r.ResolvedAt
	}
	task := &a2a.Task{ID: a2a.TaskID(r.ID), ContextID: r.ID, Status: a2a.TaskStatus{State: state, Timestamp: at}}
	task.Status.Message = a2a.NewMessageForTask(a2a.MessageRoleAgent, task, a2a.NewTextPart(message), a2a.NewDataPart(map[string]string{"request_id": r.ID, "state": r.State, "decision": r.Decision, "note": r.Note}))
	return task
}
func a2aStoreError(e error) error {
	switch {
	case errors.Is(e, ErrInvalid):
		return a2a.ErrInvalidParams
	case errors.Is(e, ErrNotFound):
		return a2a.ErrTaskNotFound
	case errors.Is(e, ErrConflict):
		return a2a.ErrInvalidParams
	default:
		return a2a.ErrInternalError
	}
}
func (h *a2aRelay) SendMessage(_ context.Context, p *a2a.SendMessageRequest) (a2a.SendMessageResult, error) {
	if p == nil || p.Tenant != "" || p.Message == nil || p.Message.Role != a2a.MessageRoleUser || p.Message.ID == "" {
		return nil, a2a.ErrInvalidParams
	}
	if p.Message.TaskID != "" || p.Message.ContextID != "" || len(p.Message.ReferenceTasks) != 0 {
		return nil, a2a.ErrUnsupportedOperation
	}
	if p.Config != nil && p.Config.PushConfig != nil {
		return nil, a2a.ErrUnsupportedOperation
	}
	if len(p.Message.Parts) != 1 || p.Message.Parts[0] == nil {
		return nil, a2a.ErrUnsupportedContentType
	}
	text := p.Message.Parts[0].Text()
	if strings.TrimSpace(text) == "" || len(text) > 2048 {
		return nil, a2a.ErrInvalidParams
	}
	// The caller supplied message ID is an idempotency key, not a decision.
	r, e := h.store.Create("agent", "a2a:"+p.Message.ID, CreateInput{Title: "Agent approval request", Description: text, ExpiresInSeconds: 120})
	if e != nil {
		return nil, a2aStoreError(e)
	}
	return taskFor(r), nil
}
func (h *a2aRelay) GetTask(_ context.Context, p *a2a.GetTaskRequest) (*a2a.Task, error) {
	if p == nil || p.Tenant != "" || p.ID == "" {
		return nil, a2a.ErrInvalidParams
	}
	r, e := h.store.Get("agent", string(p.ID))
	if e != nil {
		return nil, a2aStoreError(e)
	}
	return taskFor(r), nil
}
func (h *a2aRelay) CancelTask(_ context.Context, p *a2a.CancelTaskRequest) (*a2a.Task, error) {
	if p == nil || p.Tenant != "" || p.ID == "" {
		return nil, a2a.ErrInvalidParams
	}
	r, e := h.store.Cancel("agent", string(p.ID))
	if errors.Is(e, ErrConflict) {
		return nil, a2a.ErrTaskNotCancelable
	}
	if e != nil {
		return nil, a2aStoreError(e)
	}
	return taskFor(r), nil
}
func (h *a2aRelay) ListTasks(_ context.Context, p *a2a.ListTasksRequest) (*a2a.ListTasksResponse, error) {
	if p == nil || p.Tenant != "" || p.PageSize < 0 || p.PageSize > 100 {
		return nil, a2a.ErrInvalidParams
	}
	size := p.PageSize
	if size == 0 {
		size = 50
	}
	offset := 0
	if p.PageToken != "" {
		i, e := strconv.Atoi(p.PageToken)
		if e != nil || i < 0 || i > maxRecords {
			return nil, a2a.ErrInvalidParams
		}
		offset = i
	}
	requests, e := h.store.listAgent("agent")
	if e != nil {
		return nil, a2aStoreError(e)
	}
	tasks := make([]*a2a.Task, 0)
	for _, r := range requests {
		t := taskFor(r)
		if p.ContextID != "" && p.ContextID != t.ContextID || p.Status != "" && p.Status != t.Status.State || p.StatusTimestampAfter != nil && !t.Status.Timestamp.After(*p.StatusTimestampAfter) {
			continue
		}
		tasks = append(tasks, t)
	}
	total := len(tasks)
	if offset > total {
		offset = total
	}
	end := offset + size
	if end > total {
		end = total
	}
	next := ""
	if end < total {
		next = strconv.Itoa(end)
	}
	return &a2a.ListTasksResponse{Tasks: tasks[offset:end], TotalSize: total, PageSize: size, NextPageToken: next}, nil
}
func unsupportedEvent() iter.Seq2[a2a.Event, error] {
	return func(yield func(a2a.Event, error) bool) { yield(nil, a2a.ErrUnsupportedOperation) }
}
func (h *a2aRelay) SubscribeToTask(context.Context, *a2a.SubscribeToTaskRequest) iter.Seq2[a2a.Event, error] {
	return unsupportedEvent()
}
func (h *a2aRelay) SendStreamingMessage(context.Context, *a2a.SendMessageRequest) iter.Seq2[a2a.Event, error] {
	return unsupportedEvent()
}
func (h *a2aRelay) GetTaskPushConfig(context.Context, *a2a.GetTaskPushConfigRequest) (*a2a.PushConfig, error) {
	return nil, a2a.ErrUnsupportedOperation
}
func (h *a2aRelay) ListTaskPushConfigs(context.Context, *a2a.ListTaskPushConfigRequest) (*a2a.ListTaskPushConfigResponse, error) {
	return nil, a2a.ErrUnsupportedOperation
}
func (h *a2aRelay) CreateTaskPushConfig(context.Context, *a2a.PushConfig) (*a2a.PushConfig, error) {
	return nil, a2a.ErrUnsupportedOperation
}
func (h *a2aRelay) DeleteTaskPushConfig(context.Context, *a2a.DeleteTaskPushConfigRequest) error {
	return a2a.ErrUnsupportedOperation
}
func (h *a2aRelay) GetExtendedAgentCard(context.Context, *a2a.GetExtendedAgentCardRequest) (*a2a.AgentCard, error) {
	return nil, a2a.ErrUnsupportedOperation
}
