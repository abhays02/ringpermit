# RingPermit Edge on Cloudflare

This is an optional, independent deployment of the RingPermit approval relay. It uses a Cloudflare Worker with SQLite-backed Durable Object storage and the existing static web UI. It is not a Go binary running inside Cloudflare. The Go application remains the portable self-hosted reference.

**Status:** [live web alpha](https://ringpermit.abhays02.tech). The landing page and both health endpoints returned HTTP 200; unauthenticated REST and MCP returned HTTP 401 on December 25, 2026. The public demo is simulated. Authenticated remote lifecycle tests, a published connector and real phone delivery are still pending.

## Architecture

- A dedicated Worker named `ringpermit-edge` receives HTTP requests. The checked-in configuration does not declare zone routes or custom domains. The deployed instance also has a dedicated custom hostname, `ringpermit.abhays02.tech`, configured in Cloudflare.
- The Worker always runs before static content, so API requests cannot silently fall back to the HTML demonstration, and the Worker can apply security headers. Only files under `../web/public` are static assets; no code, environment files or database files are uploaded as assets.
- `RELAY` binds to the exported `RingPermitStore` Durable Object. Migration `v1` creates a **SQLite** storage-backed class (supported by Workers Free). Its single logical instance owns the edge request state and serializes decisions; this initial version is one operator/owner, not a multi-tenant SaaS. Never treat the public demo as a tenant boundary or use an edge and Go instance interchangeably for the same pending request.
- Owner and agent credentials are separate, high-entropy secrets. Agent credentials cannot approve an action; owner credentials are never given to agents. Requests that cannot be authenticated or safely resolved must fail closed. A delivered request, silence, an expired question, or a lost connection is never approval.
- The initial adapter does not provide native phone/audio transport. Verify protocol coverage before pointing MCP/A2A clients at this service; the Go host's protocol endpoints are not automatically available on the edge.

## Local development from a fresh clone

Prerequisites: Git, Node.js (use a currently supported LTS release, or the exact version required by the package's engines field), npm, and a shell. Commands below run inside the `cloudflare/` directory, not repository root. The package lock pins local development tooling, so use the checked-in lock rather than an unversioned global CLI.

```sh
cd cloudflare
npm ci
npm test
```

Create independent disposable **local-only** credentials; never reuse real production tokens. For example, from a POSIX shell with Node installed:

```sh
umask 077
node --input-type=module - <<'JS'
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
writeFileSync('.dev.vars', [
  'RINGPERMIT_OWNER_TOKEN=' + randomBytes(32).toString('hex'),
  'RINGPERMIT_AGENT_TOKEN=' + randomBytes(32).toString('hex'),
  ''
].join('\n'), { mode: 0o600, flag: 'wx' });
JS
npx --no-install wrangler dev --local --ip 127.0.0.1 --port 8787
```

Open `http://127.0.0.1:8787`. In another shell, check `/healthz`, `/readyz`, and the protected API routes. Verify `.dev.vars` and `.wrangler/` are ignored by Git before creating credentials. Do not print them or paste them into public issue reports, logs, browser URLs, screenshots, or communications. Keep local emulator storage only on the machine and separate from any operator data.

To check bundling and bindings without account authentication or publication:

```sh
WRANGLER_SEND_METRICS=false npx --no-install wrangler deploy --dry-run --outdir dist
```

This validates packaging, not production uptime, data migrations on a remote namespace, or real delivery. Never replace `--dry-run` with a live deploy merely to complete a local test.

## Deploy your own instance

These are manual instructions for a separately authorized deployment of your own instance. No account change is needed to run the local preview.

1. Verify the chosen account is on Workers Free with room in its limits, the intended Worker name is unused, and no existing services use this namespace. Select only the operator's intended personal account. Do not inspect or edit unrelated zones.
2. Use the locally pinned Wrangler CLI to authenticate interactively in the approved context and confirm the intended account with `npx --no-install wrangler whoami`. Never publish account IDs, API tokens, bot tokens or owner tokens to GitHub.
3. Use a private local secret file with the two names shown above, generated specifically for this deployment. Store the file outside the project or in an ignored path with restrictive permissions; inspect the names locally, not token values. When the operator authorizes publication, run `npx --no-install wrangler deploy --secrets-file /secure/path/to/deployment-secrets.env`. This command can create or update a live Worker and namespace. It is not a dry run. Delete the temporary secret file securely according to the host's policy, keeping recoverable credentials in trusted secret management. Confirm the two secret names exist, without retrieving or displaying values.
4. Verify the assigned HTTPS `workers.dev` hostname using synthetic agent requests first. Inspect readiness and authentication, test approve/reject/expire/cancel and persistence, confirm that no staging token is shared with the user UI bundle, and verify bounds, privacy and notification status. Rollback code via the operator's version history if needed; SQLite schema migrations and existing state require a separate reviewed backup/restore plan.
5. Only after approval and a passing staging test may the operator select an unused isolated custom subdomain. Do **not** modify portfolio apex/www DNS, JAMS, or existing production app routes. This configuration intentionally includes no custom domain. Never overwrite an existing Worker, zone mapping or state namespace to make a name available.

Keep provider spending controls and quotas under the operator's control. Do not automatically upgrade plans, enable paid add-ons or run unbounded load tests.

## Maintainer build workflow

The hosted alpha is connected to `main` of `abhays02/ringpermit` through Workers Builds. The build root is `cloudflare`, the build command is `npm ci && npm test`, and deployment uses the pinned Wrangler CLI with two encrypted build credentials. The production hostname is managed on the Worker, not in the repository. The free `workers.dev` hostname is also enabled. Keep the two role secrets separate and never put production credentials in Codex test environments.

For future build-watch filters, include `cloudflare/**` and `web/public/**` because the shared static assets are outside the build root. Verify the dashboard's current filters before narrowing them. Run the lockfile-backed tests from the build root before pushing runtime changes. The repository's portable Go relay is a separate deployment path.

## Free plan limits and caveats

Official Cloudflare documents currently describe the following free allowances:

| Meter | Published allowance |
|---|---:|
| Worker requests | 100,000/day |
| Worker HTTP invocation CPU | 10 ms |
| Worker memory | 128 MB |
| Durable Object requests | 100,000/day |
| Durable Object duration | 13,000 GB-seconds/day |
| SQLite rows read | 5 million/day |
| SQLite rows written | 100,000/day |
| SQLite data | 5 GB total; maximum 1 GB per object |

These are not per-user entitlements. A single human request can create several HTTP requests and database operations. As configured, even static requests traverse the Worker and use request quota. Other services sharing the account may consume available resources. Bound polling, request sizes, storage, retry attempts and concurrent work; return a visible error when unavailable. Never fail open to a human approval.

## Validation required before real use

- Verify a clean install, typecheck/test, local Worker bundling and SQLite migration.
- Test unauthenticated requests, invalid credentials, role swaps, cross-origin writes, malformed/oversized input, duplicate JSON keys and unexpected endpoints.
- Confirm duplicate submissions, concurrent approve/reject, cancellation, expiry, and restart/persistence result in a single auditable outcome.
- Verify owner and agent data exposure, generic public demo, static routing, security headers, and no leaked tokens in responses or client assets.
- Check actual remote MCP/A2A conformance separately; protocol claims require testing with real authenticated clients. Do not use arbitrary browser requests as proof of protocol support.
- Test quota exhaustion and storage failures fail closed. Test notification and voice delivery separately on real devices with consent; simulated delivery is not an end-to-end phone test.
- Verify the live staging hostname, TLS, dedicated account and namespace before exposing any non-fictional question to a real agent.

## Official documentation

- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Workers static assets and binding](https://developers.cloudflare.com/workers/static-assets/binding/)
- [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [storage limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- [Wrangler deploy and dry run](https://developers.cloudflare.com/workers/wrangler/commands/workers/)
