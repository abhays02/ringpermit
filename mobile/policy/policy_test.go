package policy

import (
	"strings"
	"testing"
	"time"
)

var instant = time.Date(2026, 12, 25, 11, 0, 0, 0, time.UTC)

func candidate() Candidate {
	return Candidate{RequestID: "req-1", AgentID: "build-agent", TaskID: "task-1", Scope: "staging release", ProposedAction: "Deploy the tested staging build", Evidence: "CI passed 17 checks; release SHA abc123", Question: "Deploy this staging build now?", Choices: []string{"Approve", "Reject"}, SuggestedChoice: "Approve", Reason: AuthorityRequired, Urgency: Normal, Deadline: instant.Add(10 * time.Minute), ActionDigest: strings.Repeat("a", 64)}
}

func TestReasonsAndQuietHours(t *testing.T) {
	c := candidate()
	if o := Evaluate(c, Context{Now: instant}); o.Route != AskNow || o.Binding == "" {
		t.Fatalf("valid request: %#v", o)
	}
	c.Reason = CanMakeSafeProgress
	if o := Evaluate(c, Context{Now: instant}); o.Route != ContinueWork {
		t.Fatalf("avoidable interruption: %#v", o)
	}
	c.Reason = InputRequired
	c.ReversibleDefault = true
	if o := Evaluate(c, Context{Now: instant}); o.Route != ContinueWork {
		t.Fatalf("reversible default: %#v", o)
	}
	c.Reason = AuthorityRequired
	if o := Evaluate(c, Context{Now: instant, QuietHours: true}); o.Route != Queue {
		t.Fatalf("quiet hours: %#v", o)
	}
	c.Urgency = Critical
	if o := Evaluate(c, Context{Now: instant, QuietHours: true, AllowCriticalOverride: true}); o.Route != Queue {
		t.Fatalf("agent cannot self-certify critical: %#v", o)
	}
	if o := Evaluate(c, Context{Now: instant, QuietHours: true, AllowCriticalOverride: true, VerifiedCritical: true}); o.Route != AskNow {
		t.Fatalf("verified critical override: %#v", o)
	}
	if o := Evaluate(c, Context{Now: instant, AlreadyOpen: true}); o.Route != ReusePending {
		t.Fatalf("duplicate: %#v", o)
	}
}

func TestRejectInvalid(t *testing.T) {
	for name, mutate := range map[string]func(*Candidate){
		"expired":           func(c *Candidate) { c.Deadline = instant },
		"no evidence":       func(c *Candidate) { c.Evidence = " " },
		"invalid reason":    func(c *Candidate) { c.Reason = "invented" },
		"overlong":          func(c *Candidate) { c.Question = strings.Repeat("x", 241) },
		"invalid option":    func(c *Candidate) { c.SuggestedChoice = "Other" },
		"no scope binding":  func(c *Candidate) { c.ActionDigest = "bad" },
		"empty choices":     func(c *Candidate) { c.Choices = nil },
		"duplicate options": func(c *Candidate) { c.Choices = []string{"Approve", "Approve"} },
	} {
		t.Run(name, func(t *testing.T) {
			c := candidate()
			mutate(&c)
			if o := Evaluate(c, Context{Now: instant}); o.Route != Block {
				t.Fatalf("%#v", o)
			}
		})
	}
}

func TestApprovalMustBeExplicitAndBound(t *testing.T) {
	c := candidate()
	o := Evaluate(c, Context{Now: instant})
	valid := Decision{RequestID: c.RequestID, BoundFingerprint: o.Binding, Choice: "Approve", Explicit: true, ActorAuthorized: true, State: "pending", DecidedAt: instant.Add(time.Minute)}
	if !AllowsAction(c, valid, "Approve", instant.Add(2*time.Minute)) {
		t.Fatal("explicit authorized exact decision rejected")
	}
	for name, mutate := range map[string]func(*Decision){
		"reject":        func(d *Decision) { d.Choice = "Reject" },
		"wrong binding": func(d *Decision) { d.BoundFingerprint = "changed" },
		"wrong request": func(d *Decision) { d.RequestID = "other" },
		"implicit":      func(d *Decision) { d.Explicit = false },
		"unauthorized":  func(d *Decision) { d.ActorAuthorized = false },
		"replay":        func(d *Decision) { d.State = "resolved" },
		"late":          func(d *Decision) { d.DecidedAt = c.Deadline },
		"future":        func(d *Decision) { d.DecidedAt = instant.Add(3 * time.Minute) },
	} {
		t.Run(name, func(t *testing.T) {
			d := valid
			mutate(&d)
			if AllowsAction(c, d, "Approve", instant.Add(2*time.Minute)) {
				t.Fatal("fail closed violated")
			}
		})
	}
	if AllowsAction(c, valid, "Approve", c.Deadline) {
		t.Fatal("cannot execute after expiry")
	}
	c.ProposedAction = "Deploy to production"
	if AllowsAction(c, valid, "Approve", instant.Add(2*time.Minute)) {
		t.Fatal("changed target requires fresh approval")
	}
}

func TestNeutralChoiceDoesNotAuthorizeAction(t *testing.T) {
	c := candidate()
	c.Reason = InputRequired
	c.Choices = []string{"Blue", "Green"}
	c.SuggestedChoice = ""
	o := Evaluate(c, Context{Now: instant})
	d := Decision{RequestID: c.RequestID, BoundFingerprint: o.Binding, Choice: "Blue", Explicit: true, ActorAuthorized: true, State: "pending", DecidedAt: instant.Add(time.Minute)}
	if AllowsAction(c, d, "Blue", instant.Add(2*time.Minute)) {
		t.Fatal("clarification cannot be treated as authority")
	}
}

func FuzzPolicyInvalidInputNeverAllows(f *testing.F) {
	f.Add("A question", "Approve", "bad", "other", false)
	f.Add("Deploy?", "Reject", strings.Repeat("a", 64), "req-1", true)
	f.Fuzz(func(t *testing.T, q, choice, digest, id string, verified bool) {
		c := candidate()
		c.Question = q
		c.ActionDigest = digest
		c.RequestID = id
		o := Evaluate(c, Context{Now: instant, QuietHours: true, AllowCriticalOverride: true, VerifiedCritical: verified})
		d := Decision{RequestID: id, BoundFingerprint: o.Binding, Choice: choice, Explicit: false, ActorAuthorized: true, State: "pending", DecidedAt: instant}
		if AllowsAction(c, d, "Approve", instant) {
			t.Fatal("implicit approval must never succeed")
		}
	})
}
