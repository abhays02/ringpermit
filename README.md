# RingPermit

Your agents can finally reach you.

A small, self-hosted Go relay for agents that need a human decision. The agent asks, you decide, and it knows whether it can continue. Silence is never approval.

## What works today

This is an early alpha. Do not use it for consequential approvals.

- The browser demo simulates an agent calling and receiving a response. All its data is fictional.
- The Go server handles real request and decision state changes, with separate agent and owner credentials.
- MCP includes `should_ask_human` for deciding when to interrupt you. It gives advice, not authority.
- Requests are saved atomically in an owner-only JSON file. One server writer only; SQLite and PostgreSQL are planned.
- Native phone notifications, production enrollment and end-to-end voice are not live.

## Try it without an account

[Try the browser demo](https://ringpermit.abhays02.tech). The call and decision are simulated; no real phone is contacted. No account, model API or payment needed. You can also open `web/public/index.html` locally.

## Run locally

Go 1.27.5:

```sh
go mod download
go test ./...
mkdir -p bin
CGO_ENABLED=0 go build -trimpath -o bin/ringpermit ./cmd/ringpermit
```

Create two independent credentials for private local testing:

```sh
umask 077
export RINGPERMIT_AGENT_TOKEN="$(openssl rand -hex 32)"
export RINGPERMIT_OWNER_TOKEN="$(openssl rand -hex 32)"
export RINGPERMIT_DATA_DIR="$(mktemp -d)"
export RINGPERMIT_ADDR=127.0.0.1:8080
./bin/ringpermit
```

Open [127.0.0.1:8080](http://127.0.0.1:8080). Never give your owner token to an agent. The [deployment guide](docs/DEPLOYMENT.md) includes an API walkthrough.

## Cloudflare deployment

The optional [Cloudflare edge adapter](cloudflare/README.md) runs on Workers and SQLite Durable Objects without replacing the Go relay. The [web alpha](https://ringpermit.abhays02.tech) is deployed on Workers Free. The landing page, `/healthz`, `/readyz`, and unauthenticated REST/MCP rejection were checked over HTTPS. The authenticated lifecycle has been tested locally; native phone delivery and A2A are not implemented on the edge yet.

## Under the hood

- [Pulse](.github/agents/pulse.agent.md): Go relay, authenticated REST and MCP/A2A adapters.
- [Canvas](.github/agents/canvas.agent.md): product interface, motion and fictional phone demo.
- [Harbor](.github/agents/harbor.agent.md): infrastructure, deployment and release checks.
- [Human Layer](.github/agents/human-layer.agent.md): question policy, docs and Android approval experience.

These are permanent, versioned agent profiles. On GitHub, select them through the agent picker when Copilot cloud agent is enabled. Supported local Codex clients can load the same names from [`.codex/agents/`](.codex/agents); other Codex sessions can read [AGENTS.md](AGENTS.md) and the role profiles. Profiles do not run automatically or represent separate GitHub users.

The server uses the official [MCP Go SDK](https://github.com/modelcontextprotocol/go-sdk) and [A2A Go SDK](https://github.com/a2aproject/a2a-go). Basic routing needs no LLM. The web interface is embedded in the Go binary, so Node is not needed at runtime.

[Design](docs/DESIGN.md) · [Human layer](docs/HUMAN-LAYER.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md)

## What is left

- Test expiry, idempotency, privilege boundaries, concurrent decisions and malformed requests.
- Test MCP and A2A with independent clients.
- Enforce question policy in the relay and verify scope binding end to end.
- Add secure QR pairing and Firebase notifications; build Android and test locked-screen rings, accept and decline.
- Publish a verified one-click Railway template with clear costs and a self-hosting option.
- Evaluate [Telegram Serverless](docs/TELEGRAM-SERVERLESS.md). Developer access and gateway compatibility are pending.
- Get an independent security review and document remaining limits before production.

## Support the project

RingPermit is MIT-licensed and runs locally without a Railway account.

- [Try Railway with my referral link](https://railway.com?referralCode=6-EcUn). Eligible new accounts receive Railway credits, and I may earn a commission if you become a paying customer. Hosting costs depend on usage.
- The one-click RingPermit template is not verified yet. See the [deployment guide](docs/DEPLOYMENT.md) for current setup options.

## License

MIT. Dependencies retain their respective licenses. RingPermit is a new implementation; earlier open-source agent-call projects served as behavioral inspiration.
