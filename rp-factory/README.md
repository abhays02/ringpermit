# RingPermit private Factory host

Run from the RingPermit checkout on a POSIX system with Go, Node.js and npm on PATH. Tested on Linux with Go 1.27.5, Node 24.22.3 and npm 11.19.1. Install the required Go toolchain before running. The runner uses the parent Go module and also supports a standalone Factory directory beside a ringpermit checkout.

From the repository root, populate the dependency caches once. These install steps require registry access or cached packages. Skip them when dependencies are already installed.

```sh
GOWORK=off go mod download
cd rp-factory
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

The runner builds the Go client and relay offline with read-only module files and writes binaries under the ignored .local directory. It respects the Go cache locations reported by go env. The Node harness starts with only PATH and a local HOME. No Cloudflare, Firebase or model credentials are needed. The local relay and the wireless Worker have separate state. This test does not connect to a deployed Worker or a phone.

Both npm test and npm start build the relay and independent Go client. They run a disposable synthetic request, owner rejection and status check. Only start keeps the processes alive. Ctrl-C stops them and removes the temporary credentials and relay data. Never supply production credentials. Use a private machine and leave both ports unforwarded.

The Go relay listens on 127.0.0.1 port 17411. Mastra listens on 127.0.0.1 port 17412. The console reports a private client file path, never its contents. A client reads that file as a bearer token. Use A2A-Version 1.0 and Authorization Bearer on both routes.

- GET /api/.well-known/ringpermit/agent-card.json
- POST /api/a2a/ringpermit with JSON-RPC SendMessage, ROLE_USER, a fresh messageId and one text part containing request or status followed by a space and the relay ID.

The command task completes with a text artifact. Only the embedded relay state represents a decision. The command agent can ask a fixed synthetic question and poll via A2A GetTask. It cannot approve, cancel, deploy, dial or receive push callbacks. The test owner resolves via a separate authenticated REST request. Subsequent requests remain pending until expiry. The Go probe uses the official Go SDK to discover and call Mastra. It runs alongside RingPermit and does not modify the relay binary's behavior.

The host uses MastraFactory migrate, prepare and finalize with ephemeral LibSQL, Mastra Code and Hono. The HTTP allowlist protects the two A2A routes and hides all administrative and coding routes. No repository provider, sandbox, platform, model provider, shared workspace or persistent secrets are configured. The Code agent registers but does not execute coding jobs. The review agent uses a deterministic local model adapter. Do not expose this development host as a multi-user service.

For future coding sessions configure a dedicated RingPermit repository integration, isolated execution provider, model access, authenticated administration and persistent encrypted storage separately. Review the [Factory deployment guide](https://factory.mastra.ai/deployment) first.
