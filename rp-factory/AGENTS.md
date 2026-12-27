# RingPermit private worker

Work only on RingPermit. Read the repository root's AGENTS.md and matching specialty profile. Begin each change by refreshing the inventory below against the current commit, recording dirty files and tracing each affected caller to its actual entry point. Map authorization, state transitions, payloads, dependencies, storage and error cases before modifying anything. Keep independent work on isolated branches. Never import credentials from the environment or inspect legacy secrets.

Preserve working features and connections. For replacement work, first capture baseline behavior and regression tests, then prove equivalence through both callers and consumers. Never remove code or weaken checks to hide failures. Verify real builds, startup, authenticated requests, wrong-role denial, replay, expiry and cleanup. Label synthetic fixtures, disabled functions and unverified external effects explicitly. Report exact commands, revisions, evidence and limitations. No production, publication, paid provisioning, real phone calls, live push or payments.

## Baseline for interoperability work

The root Go module and ringpermit-wireless-stage are distinct implementations. Recheck both before drawing conclusions about release parity.

- cmd/ringpermit builds the embedded web server. internal/relay.NewHandler exposes healthz, readyz and /api/v1/requests. Agent creates, owner lists and decides, either role gets or cancels under store rules. Store.Open, Create, Get, List, Resolve, Cancel and transition manage persistence, idempotency and expiry.
- The Go A2A card at /.well-known/agent-card.json advertises /a2a when a public origin is configured. a2aRelay maps SendMessage and GetTask to human consent using a2a-go/v2 2.9.0. Never turn an agent continuation into a decision. The separate /mcp Go SDK 1.9.1 exposes should_ask_human, request_approval, get_status and cancel_request. MCP tests do not prove A2A.
- mobile/policy validates Candidate, Fingerprint, Evaluate and AllowsAction. The private stage Android classes are MainActivity, WirelessActivity, Client, Relay, Vault, PushApp, RefreshJob and Wake. Firebase Messaging 24.1.1 is a dependency. Local TLS exercises Relay.java only. No on-device push was established.
- The private edge RingPermitStore Durable Object uses SQLite and http, store, mobile and mcp modules. Preserve /mobile/invite, pair, requests, decision, status, push, revoke and claim boundaries. The staging spool helper writes a fixed callback file. Test only with a temporary directory. A successful claim does not establish a SIP connection.
- In this host server.mjs initializes Factory, Code and the command Agent. The local model adapter issues fixed A2A commands only. client.go uses the root Go module for reverse discovery and execution. test.mjs owns the synthetic owner role. No coding model, repository write access or deploy route is exposed over A2A.
