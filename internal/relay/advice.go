package relay

import (
	"encoding/json"
	"time"

	"github.com/abhays02/ringpermit/mobile/policy"
)

// Advisory fields are agent assertions, not verified authority facts. The
// policy tool never mutates request storage or the owner decision plane.
type advisoryInput struct {
	RequestID       string   `json:"request_id" jsonschema:"Agent correlation ID"`
	TaskID          string   `json:"task_id" jsonschema:"Agent task ID"`
	Scope           string   `json:"scope" jsonschema:"Bounded action scope"`
	ProposedAction  string   `json:"proposed_action" jsonschema:"Proposed action; not an executable command"`
	Evidence        string   `json:"evidence" jsonschema:"Agent-supplied evidence (not independently verified)"`
	Question        string   `json:"question" jsonschema:"Explicit decision question"`
	Choices         []string `json:"choices" jsonschema:"Two to five possible choices"`
	SuggestedChoice string   `json:"suggested_choice,omitempty" jsonschema:"Optional UI suggestion, not authority"`
	Reason          string   `json:"reason" jsonschema:"authority_required, input_required, meaningful_decision, or can_make_safe_progress"`
	Urgency         string   `json:"urgency" jsonschema:"normal, urgent, or critical (unverified)"`
	DeadlineSeconds int      `json:"deadline_seconds" jsonschema:"Deadline from 5 to 3600 seconds"`
}
type advisoryResult struct {
	Route               string `json:"route"`
	Explanation         string `json:"explanation"`
	ProposalFingerprint string `json:"proposal_fingerprint,omitempty"`
	AdvisoryOnly        bool   `json:"advisory_only"`
	VerifiedCritical    bool   `json:"verified_critical"`
}

func advice(in advisoryInput) advisoryResult {
	blocked := func(reason string) advisoryResult {
		return advisoryResult{Route: string(policy.Block), Explanation: reason, AdvisoryOnly: true}
	}
	if in.DeadlineSeconds < 5 || in.DeadlineSeconds > 3600 {
		return blocked("Invalid deadline")
	}
	// Agent claims of safety do not establish existing authorization. No
	// trusted executor or permission registry has been integrated in alpha.
	if policy.Reason(in.Reason) == policy.CanMakeSafeProgress {
		return blocked("Agent-declared safe progress is not verified; independently establish authority before action")
	}
	now := time.Now().UTC()
	action, _ := json.Marshal(struct{ Scope, Action string }{in.Scope, in.ProposedAction})
	c := policy.Candidate{
		RequestID: in.RequestID, AgentID: "agent", TaskID: in.TaskID, Scope: in.Scope, ProposedAction: in.ProposedAction, Evidence: in.Evidence, Question: in.Question, Choices: in.Choices, SuggestedChoice: in.SuggestedChoice, Reason: policy.Reason(in.Reason), Urgency: policy.Urgency(in.Urgency), Deadline: now.Add(time.Duration(in.DeadlineSeconds) * time.Second), ActionDigest: digest(string(action)),
	}
	// No model-provided VerifiedCritical, AlreadyOpen, authority, quiet-hours
	// overrides or reversible-default claims are accepted. They require trusted
	// owner settings and a bound-action store which this alpha does not have.
	result := policy.Evaluate(c, policy.Context{Now: now})
	if result.Route == policy.ContinueWork {
		return blocked("No trusted permission context is available")
	}
	return advisoryResult{Route: string(result.Route), Explanation: result.Explanation, ProposalFingerprint: result.Binding, AdvisoryOnly: true, VerifiedCritical: false}
}
