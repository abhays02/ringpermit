# RingPermit private Factory host

Run in /workspace/rp-factory only. Node 24.22.3, npm 11.19.1 and Go 1.27.5 were used. The sibling RingPermit checkout supplies the relay and the a2a-go/v2 dependency graph at 77873a6. The runner uses the existing offline Go caches and writes binaries only to .local here.

```sh
cd /workspace/rp-factory
# Only for a fresh install
HOME="$PWD/.local" npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Both commands build the relay and independent Go client. They run a disposable synthetic request, owner rejection and status check. Only start keeps the processes alive. Ctrl-C stops them and removes the temporary credentials and relay data. Never supply production credentials. Use a private machine and leave both ports unforwarded.

The Go relay listens on 127.0.0.1 port 17411. Mastra listens on 127.0.0.1 port 17412. The console reports a private client file path, never its contents. A client reads that file as a bearer token. Use A2A-Version 1.0 and Authorization Bearer on both routes.

- GET /api/.well-known/ringpermit/agent-card.json
- POST /api/a2a/ringpermit with JSON-RPC SendMessage, ROLE_USER, a fresh messageId and one text part containing request or status followed by a space and the relay ID.

The command task completes with a text artifact. Only the embedded relay state represents a decision. The command agent can ask a fixed synthetic question and poll via A2A GetTask. It cannot approve, cancel, deploy, dial or receive push callbacks. The test owner resolves via a separate authenticated REST request. Subsequent requests remain pending until expiry. The Go probe uses the official Go SDK to discover and call Mastra. It runs alongside RingPermit and does not modify the relay binary's behavior.

The host uses MastraFactory migrate, prepare and finalize with ephemeral LibSQL, Mastra Code and Hono. The HTTP allowlist protects the two A2A routes and hides all administrative and coding routes. No repository provider, sandbox, platform, model provider, shared workspace or persistent secrets are configured. The Code agent registers but does not execute coding jobs. The review agent uses a deterministic local model adapter. Do not expose this development host as a multi-user service.

For future coding sessions configure a dedicated RingPermit repository integration, isolated execution provider, model access, authenticated administration and persistent encrypted storage separately. Review the [Factory deployment guide](https://factory.mastra.ai/deployment) first.
