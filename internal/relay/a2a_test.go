package relay

import (
	"context"
	"errors"
	"testing"

	"github.com/a2aproject/a2a-go/v2/a2a"
)

func TestA2ARequiresIndependentHumanDecision(t *testing.T) {
	s, e := Open(t.TempDir()+"/data", nil)
	if e != nil {
		t.Fatal(e)
	}
	h := &a2aRelay{store: s}
	req := &a2a.SendMessageRequest{Message: a2a.NewMessage(a2a.MessageRoleUser, a2a.NewTextPart("Approve staging deploy?"))}
	got, e := h.SendMessage(context.Background(), req)
	if e != nil {
		t.Fatal(e)
	}
	task := got.(*a2a.Task)
	if task.Status.State != a2a.TaskStateInputRequired {
		t.Fatalf("unexpected state %s", task.Status.State)
	}
	req.Message.TaskID = task.ID
	if _, e = h.SendMessage(context.Background(), req); !errors.Is(e, a2a.ErrUnsupportedOperation) {
		t.Fatalf("agent continuation: %v", e)
	}
	if _, e = s.Resolve(string(task.ID), "approve", ""); e != nil {
		t.Fatal(e)
	}
	status, e := h.GetTask(context.Background(), &a2a.GetTaskRequest{ID: task.ID})
	if e != nil || status.Status.State != a2a.TaskStateCompleted {
		t.Fatalf("after decision: %+v %v", status, e)
	}
}
