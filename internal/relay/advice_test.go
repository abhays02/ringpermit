package relay

import "testing"

func TestAdvisoryNeverConfersPermission(t *testing.T) {
	valid := advisoryInput{RequestID: "r1", TaskID: "t1", Scope: "staging", ProposedAction: "release", Evidence: "tests passed", Question: "Deploy?", Choices: []string{"Approve", "Reject"}, Reason: "authority_required", Urgency: "critical", DeadlineSeconds: 30}
	result := advice(valid)
	if result.Route != "ask_now" || !result.AdvisoryOnly || result.VerifiedCritical || result.ProposalFingerprint == "" {
		t.Fatalf("advisory outcome %+v", result)
	}
	valid.Reason = "can_make_safe_progress"
	result = advice(valid)
	if result.Route != "block" || !result.AdvisoryOnly {
		t.Fatalf("unverified safety claim %+v", result)
	}
	valid.Reason = "authority_required"
	valid.Choices = []string{"Approve", "Approve"}
	if result = advice(valid); result.Route != "block" {
		t.Fatalf("invalid choices %+v", result)
	}
}
