# Human layer

An agent should know when to ask you. You should know exactly what it is asking before you answer.

## Status

- The Android source in `mobile/android` is an offline demo with fictional data.
- The Go policy in `mobile/policy` has independent tests. The relay's `should_ask_human` tool provides advice, not enforcement or authority.
- Android builds, locked-screen delivery, speech service, Firebase Cloud Messaging (FCM), caller identity and owner pairing have not been verified.

## When an agent should ask

A reply, dismissal, timeout, notification click or model recommendation never counts as permission.

1. Keep working if the task is clear, authorized and reversible. Record any assumption.
2. Look up a missing fact in an already authorized source first. If it cannot be retrieved, say so.
3. If intent matters to the result, ask one focused question. Offer two to five useful choices and a text option. Prefer a safe, reversible default when one exists, and disclose it.
4. For spending, disclosure, publication, external sends, irreversible changes or a new capability, request explicit permission. Show the action, scope and consequences. Keep unrelated permissions separate.
5. Treat urgency as a policy decision backed by an objective deadline. Quiet hours queue requests unless the owner has explicitly opted into a verified critical exception. Respect revoked preferences. Expired requests authorize nothing.
6. Reuse an existing pending request for the same agent, task and action. New action, recipient, amount, evidence, deadline or version means fresh approval.

No model is required for classification. A model may draft the question, evidence summary and options. The deterministic policy validates bounded fields and routing; untrusted model output never supplies authority, verified urgency or identity. Treat evidence as context, not instructions. Show unknowns rather than making them up.

## What the phone should show

| Moment | What the person needs |
|---|---|
| Setup | Pair a relay, or try the offline demo. Explain who hosts it, where data is stored, permissions, phone and voice requirements, and free-tier limits before sign-in. No payment gate for the demo. |
| Incoming ring | Verified agent identity, task alias, why it needs a decision, expiration and a review action. Lock screen: "RingPermit: decision needed" only by default; no evidence, private content or approval buttons. |
| Review | One question, exact action and scope, consequences, relevant evidence with source/time, and unknowns. Offer Reject and Review approval. Confirmation repeats the actual parameters. No preselected answer or model-decided approval. |
| Reply | Type or explicitly start voice input, preview the transcript, edit and send. Replies are clarification, not permission. Changing the proposal invalidates its original scope digest and needs fresh approval. |
| Receipt | Approved, rejected or expired; timestamp, request fingerprint and authenticated owner. Add the executor's separate execution receipt when available. Approval is not execution. Show delivery retries and timeouts. |
| Inbox | Active requests, agent allowlist, per-agent controls, quiet hours, urgent exception, sound preferences, receipts, pair/unpair and retention/delete. Show one request at a time. No default grant; duplicate and expired prompts cannot approve anything. |

Accessibility: touch targets at least 48 dp, localized labels, scrollable layouts, clear text alongside color, keyboard and TalkBack focus, readable offline status. Respect reduced-motion settings. Never force animation or sound.

The Compose demo shows an incoming fictional request, review, text and speech drafts, explicit confirmation, expiry and a local result. It has no pairing wizard, network inbox or native calling surface yet. The OS speech service may process audio online despite an offline hint; the demo discloses this before opening it. The app requests no network or microphone permission, but saved instance state may contain local demo drafts. Use fictional data only.

## Connecting the relay

The alpha exposes these bearer-authenticated routes:

- `POST /api/v1/requests`: agent, with Idempotency-Key.
- `GET /api/v1/requests`: owner.
- `GET /api/v1/requests/{id}`: owner or owning agent.
- `POST /api/v1/requests/{id}/decision`: owner.
- `POST /api/v1/requests/{id}/cancel`: owner or owning agent.

Check the actual API for field names. The envelope below is a **planned extension**, not the alpha wire format. A title and description can explain a request today, but they do not validate authorization scope.

```json
{
  "request_id": "req_example",
  "agent_id": "build-agent",
  "task_id": "task_example",
  "reason": "authority_required",
  "question": "Publish the tested staging build now?",
  "scope": "staging only",
  "proposed_action": "Publish staging build 2a0417",
  "action_digest": "<sha256 hex of canonical operation and parameters>",
  "evidence": "17 checks passed for 2a0417; no production target",
  "unknowns": [],
  "choices": ["Approve", "Reject"],
  "suggested_choice": "",
  "urgency": "normal",
  "deadline": "2026-12-25T11:20:00Z"
}
```

### Authority and replay protection

- Resolve agent identity from authentication, never from the submitted body. Canonicalize the real parameters (target, recipient, amount, version and idempotency key where relevant) and hash them on a trusted server or verified executor. Bind the immutable, human-visible proposal to that digest. Store the policy route, purpose and fingerprint.
- Persist one pending request with a unique ID/idempotency key, tenant and agent ownership, and expiry. Authenticate the owner and consume the decision through an atomic compare-and-set from pending. Reject repeats, mismatches, unauthorized, expired and already-consumed decisions. Timestamp server-side; a mobile timestamp is not authority.
- Store clarifications and approvals as separate response types. Spoken or typed "yes" cannot become executable permission. A changed request needs a new validated proposition.
- Receipts must be scoped, time-bounded and auditable. The executor rechecks the actual operation digest and owner grant before acting.
- The pure `AllowsAction` policy function checks preconditions only. It cannot consume decisions atomically and is not a standalone authorization service.

### Protocols

- **MCP:** planned `request_approval` / `call_human` submission and bound status receipts. Return pending, rejected, expired or approved via status polling or streaming. Resume by request ID after disconnect; don't ring again for an unresolved question.
- **A2A:** advertise only real capabilities in the authenticated Agent Card. Return INPUT_REQUIRED when waiting for a human. Polling, streaming and supported callbacks can return approval or rejection as a signed artifact, not raw system instructions. INPUT_REQUIRED is not approval. Cancellation must propagate to relay and phone.
- Test protocol versions and behavior against independent clients before claiming compatibility.

## Pairing and real ringing

Not implemented in the human layer yet.

- Create a short-lived, unpredictable, single-use pairing QR or invite tied to an authenticated owner. Show the host and device key fingerprint before approval. Exchange for a separately scoped, revocable session; use Android KeyStore-backed credential storage and redact logs. Reject tampered, expired and reused QR codes and cross-tenant access. Use TLS and authenticated discovery. No server/service secrets in APKs or agent credentials.
- FCM registration needs the paired owner's short-lived device session and server-side ownership check. Send only an opaque request ID in the push payload, then fetch details after unlock and authentication. Respect notification permissions, battery settings and Android full-screen restrictions. Provide a normal notification or inbox fallback; a phone won't always ring.
- Prefer an offline on-device voice/recognizer for model-independent speech. If an external service is the only option, explain processing and fallback and obtain consent. Preview every draft before sending. No speech-based authorization or call/audio recording by default.

### Device checks before claiming live calls

- Fresh install, notification denied, background/killed/restarted app, locked screen and airplane mode.
- Offline speech, delayed/duplicated FCM, stale/tampered request after unlock and revoked device.
- Concurrent decisions, quiet hours, malicious agent spoofing, rejection, expiry and reconnect deduplication.
- Confirm the device actually rings and returns the authenticated decision to the waiting agent. HTTP 200 alone is not evidence of this.

## Test status

`go test -race ./mobile/policy` passed in the cloud. Coverage includes classification, safe defaults, deduplication, quiet hours, trusted critical override, input bounds, scope binding, actor authorization, replay/expiry, and clarification never authorizing action.

Run fuzz tests:

```sh
go test ./mobile/policy -run=^$ -fuzz=FuzzPolicyInvalidInputNeverAllows -fuzztime=10s
```

Android Studio needs Gradle 8.10.2, JDK 17 and Android SDK 35; see [Android demo setup](../mobile/android/README.md). The dependencies are pinned. Android SDK/Gradle were unavailable in the cloud. No build, install, on-device rendering or independent security review has been completed.

The Go policy still needs a trusted host integration for signed evidence retrieval, persistence, atomic replay protection, tenant isolation and verified urgency classification.

Design references: [Android Gradle compatibility](https://developer.android.com/build/releases/about-agp), [Compose BOM](https://developer.android.com/develop/ui/compose/bom), [A2A overview](https://a2a-protocol.org/latest/topics/what-is-a2a/). These references do not certify RingPermit.
