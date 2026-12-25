# Security model and release gates

**Alpha warning:** This is an experimental single-operator service. It has not
been audited, deployed or proved safe for high-impact decision-making. The
fictional browser demo is not a phone or identity system. Do not let an agent
perform a consequential action merely because text in a request says
"approved"; require an authenticated, current, explicit decision.

## Trust boundary

Three paths are intentionally separate:

| Interface | Authority | Expected scope |
|---|---|---|
| Public health and embedded landing/demo | None | Static demonstration and minimal health metadata only |
| Agent REST or MCP/A2A | Independent agent credential | Create and read/cancel own requests; no owner decisions |
| Owner REST | Independent owner credential | Review and explicitly approve/deny or cancel requests |

Do not give the agent the owner token. Both credentials must be independently
random, with at least 32 characters, managed out of band and rotated together
with a documented incident response if compromised. A bearer token identifies
one role in the alpha; all clients sharing the agent token share one identity. It is **not** multi-tenant identity or a scoped user
directory. Rotate and revoke tokens locally; never allow an agent to mint
a more privileged credential. For external clients, use approved secure
configuration. OAuth/multi-owner/device enrollment remain release gates.

## Design requirements

- Validate and bound all text, JSON, request body sizes, TTLs, requests per
  time window and persisted state. Treat agent text as untrusted data;
  no HTML interpretation, shell execution, or tool execution implied by it.
- Persist idempotency keys and one-time terminal decisions. Concurrent
  approve/deny, duplicate events, expiry or cancel may produce at most one
  authoritative terminal result. No approval on timeouts or disconnects.
- Preserve exact action and target when presenting a decision to a person.
  An approved request does not authorize any changed target or broader action.
- Serve only same-origin static content; never place real tokens in
  downloadable JavaScript, HTML, URLs, localStorage, telemetry, denial
  messages, or logs. No secrets embedded in app binaries or container layers.
- Use HTTPS for non-loopback access. Forwarded host/scheme and IP headers
  are not trusted identities. Restrict origins and CORS; avoid wildcard access.
- Keep the state directory private; encrypt storage/backup or use a vetted
  platform-provided encrypted volume if sensitive data must be retained.
  Avoid storing sensitive context unnecessarily. File-backed alpha must run
  one instance; backup, expiry cleanup, retention policy and recovery must
  be verified before production. Local filesystem permissions are not a
  claim of encryption at rest.
- Container runs a non-root relay. A dedicated volume may require a root
  initialization step; the entrypoint drops privileges before starting the
  service and refuses symlinks or arbitrary privileged paths.
- A future Android enrollment must require short-lived one-use proof and
  device-bound credentials; no token minting based on caller-chosen user ID.
  FCM device tokens and service credentials are private. App and relay must
  authenticate and verify origin, request ID and decision before acknowledging.
- Reasoning and suggested replies, if offered by an AI in the future, must
  be presented as suggestions. Never use additional model calls to silently
  approve, leak context, or bypass the designated human.

## Verification matrix

Run manually with Go 1.27.5 (the GitHub workflow is manual-only):

```sh
go mod verify
go vet ./...
go test -race -count=1 ./...
CGO_ENABLED=0 go build -mod=readonly -trimpath -o /tmp/ringpermit ./cmd/ringpermit
python3 deploy/smoke.py /tmp/ringpermit
go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...
```

A clean check increases confidence but isn't a security audit. Treat a
vulnerability database outage, skipped test, or failed tool as unverified.
Review dependency and container base versions for current vulnerabilities.

| Gate | Evidence required before release |
|---|---|
| REST auth and privilege isolation | Anonymous request rejected; wrong role cannot approve; guessing ID does not grant access; owner/agent tokens distinct |
| Replay and races | Same idempotency key cannot create a second action; changed payload with reused key refused; concurrent opposing decisions yield exactly one final state |
| Expiry/cancel | Timeout, cancel, restart across expiry never resolve approved; expired approval is rejected and not revived |
| Input limits | Oversize/malformed/extra fields rejected; invalid/large TTL rejected; per-credential creation bounded |
| Storage and recovery | Atomic writes; private modes; disk errors fail closed; existing request survives restart; single writer only |
| Fuzzing | Fuzz JSON/parser and lifecycle transition inputs; rerun saved corpus; no panic, unauthorized decision, or data disclosure |
| MCP | Real official SDK client initializes, lists only intended tools, invokes synthetic request, then reads result; unauthenticated and owner-role bypass rejected |
| A2A | If an A2A endpoint is implemented, official SDK client discovers truthful agent card, creates an authenticated task, observes input-required state, obtains explicit human decision, and cancels/expires safely. Until tested, no A2A compatibility or agent-card claim |
| Web | Browser demo uses fictional state only; no background external requests/credential leaks; keyboard and screen-reader paths and reduced motion; injection payload rendered as text |
| Container | Build and start actual image; check non-root runtime, TLS proxy, private persistent volume; verify restart behavior |
| Android and FCM | Secure enrollment, notification permissions, current-device receipt and lockscreen ring, actual voice/text reply, cancellation and replay; not yet verified |

Keep test data fictional and use test-only secrets. No external live phone call
or paid deployment is needed to test the Go relay.

## Incident response and reporting

If a token may have leaked, stop the relay, revoke/rotate both credentials,
invalidate any outstanding approvals and review affected request IDs and
logs without copying sensitive payloads. Do not ask an agent to complete
previously pending actions until the incident has been reviewed. Do not delete
or overwrite audit/backup data without an operator's approval.

Until a private security reporting channel is designated, report suspected
vulnerabilities without exploit details or secrets in public issues and
request a private contact from maintainers. Do not disclose live instance
details, service account credentials, user data or unreleased exploit steps.
