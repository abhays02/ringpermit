// Package policy is a deterministic human-interruption and authority policy.
// It does not call a model, identify users, send notifications, or execute
// actions. The caller must authenticate and atomically consume decisions.
package policy

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Reason string

const (
	CanMakeSafeProgress Reason = "can_make_safe_progress"
	AuthorityRequired   Reason = "authority_required"
	InputRequired       Reason = "input_required"
	MeaningfulDecision  Reason = "meaningful_decision"
)

type Urgency string

const (
	Normal   Urgency = "normal"
	Urgent   Urgency = "urgent"
	Critical Urgency = "critical"
)

type Route string

const (
	Block        Route = "block"
	ContinueWork Route = "continue_work"
	AskNow       Route = "ask_now"
	Queue        Route = "queue"
	ReusePending Route = "reuse_pending"
)

// Candidate is the complete, immutable proposition carried between the bot,
// owner, and executor. ActionDigest must hash canonical action parameters.
type Candidate struct {
	RequestID, AgentID, TaskID, Scope, ProposedAction, Evidence, Question string
	Choices                                                               []string
	SuggestedChoice                                                       string // UI hint, never an authorization
	Reason                                                                Reason
	Urgency                                                               Urgency
	Deadline                                                              time.Time
	ActionDigest                                                          string
	ReversibleDefault                                                     bool
}

// Context is trusted caller state. Never populate VerifiedCritical or
// AlreadyOpen solely from an untrusted model's output.
type Context struct {
	Now                                                              time.Time
	QuietHours, AllowCriticalOverride, VerifiedCritical, AlreadyOpen bool
}

type Outcome struct {
	Route       Route
	Explanation string
	Binding     string
}

func textOK(s string, max int) bool {
	if s == "" || strings.TrimSpace(s) == "" || !utf8.ValidString(s) || utf8.RuneCountInString(s) > max {
		return false
	}
	for _, r := range s {
		if unicode.IsControl(r) {
			return false
		}
	}
	return true
}

func valid(c Candidate, now time.Time) string {
	for _, field := range []struct {
		s   string
		max int
	}{{c.RequestID, 128}, {c.AgentID, 128}, {c.TaskID, 128}, {c.Scope, 240}, {c.ProposedAction, 500}, {c.Evidence, 1200}, {c.Question, 240}} {
		if !textOK(field.s, field.max) {
			return "Missing, oversized, or invalid request field"
		}
	}
	if now.IsZero() || !c.Deadline.After(now) || c.Deadline.After(now.Add(24*time.Hour)) {
		return "Invalid or elapsed deadline"
	}
	if len(c.ActionDigest) != 64 {
		return "A SHA-256 action digest is required"
	}
	if _, err := hex.DecodeString(c.ActionDigest); err != nil {
		return "Invalid action digest"
	}
	switch c.Reason {
	case CanMakeSafeProgress, AuthorityRequired, InputRequired, MeaningfulDecision:
	default:
		return "Unknown decision reason"
	}
	switch c.Urgency {
	case Normal, Urgent, Critical:
	default:
		return "Unknown urgency"
	}
	if len(c.Choices) < 2 || len(c.Choices) > 5 {
		return "Provide two to five explicit choices"
	}
	seen := map[string]bool{}
	found := c.SuggestedChoice == ""
	for _, choice := range c.Choices {
		if !textOK(choice, 80) || seen[strings.ToLower(strings.TrimSpace(choice))] {
			return "Invalid or duplicate choice"
		}
		seen[strings.ToLower(strings.TrimSpace(choice))] = true
		if choice == c.SuggestedChoice {
			found = true
		}
	}
	if !found {
		return "Suggested choice is not one of the offered choices"
	}
	if c.Reason == AuthorityRequired && (len(c.Choices) != 2 || !(c.Choices[0] == "Approve" && c.Choices[1] == "Reject" || c.Choices[0] == "Reject" && c.Choices[1] == "Approve")) {
		return "Authority requests require Approve and Reject choices"
	}
	return ""
}

// Fingerprint binds the full proposition, not merely a friendly title. Store
// the canonical per-request value beside the pending row before delivery.
func Fingerprint(c Candidate) string {
	c.Deadline = c.Deadline.UTC()
	data, _ := json.Marshal(c) // only strings, booleans, valid time, and string slice
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// Evaluate is deterministic and has no side effects. A Block means stop the
// risky action (do not assume approval), while ContinueWork applies only to
// bounded reversible defaults that the agent already has permission to do.
func Evaluate(c Candidate, ctx Context) Outcome {
	if reason := valid(c, ctx.Now); reason != "" {
		return Outcome{Route: Block, Explanation: reason}
	}
	binding := Fingerprint(c)
	switch {
	case c.Reason == CanMakeSafeProgress:
		return Outcome{ContinueWork, "No meaningful decision is required; continue reversible authorized work", binding}
	case c.Reason == InputRequired && c.ReversibleDefault:
		return Outcome{ContinueWork, "A safe reversible default is available; record the assumption", binding}
	case ctx.AlreadyOpen:
		return Outcome{ReusePending, "One request is already pending; reuse it", binding}
	case ctx.QuietHours && !(c.Urgency == Critical && ctx.AllowCriticalOverride && ctx.VerifiedCritical):
		return Outcome{Queue, "Respect owner quiet hours; never authorize on timeout", binding}
	default:
		return Outcome{AskNow, "A scoped, evidence-backed human decision is needed", binding}
	}
}

type Decision struct {
	RequestID, BoundFingerprint, Choice, State string
	Explicit, ActorAuthorized                  bool
	DecidedAt                                  time.Time
}

// AllowsAction checks the exact proposed operation. Caller MUST obtain the
// owner identity from authenticated server state, not a wire field, and make
// the pending -> consumed transition atomic with this check. This function
// is not itself an authority issuer or replay-resistant storage.
func AllowsAction(c Candidate, d Decision, approvalChoice string, now time.Time) bool {
	return valid(c, now) == "" && c.Reason == AuthorityRequired &&
		approvalChoice == "Approve" &&
		d.State == "pending" && d.RequestID == c.RequestID &&
		d.Explicit && d.ActorAuthorized && d.Choice == approvalChoice &&
		d.BoundFingerprint == Fingerprint(c) && !d.DecidedAt.IsZero() &&
		!d.DecidedAt.After(now) && d.DecidedAt.Before(c.Deadline)
}
