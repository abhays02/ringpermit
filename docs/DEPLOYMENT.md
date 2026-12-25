# Deployment

## What you can try today

RingPermit is an **alpha**. The browser walkthrough demonstrates a fictional
agent asking a human for a decision. It does not dial a phone, use an LLM, send
a notification, or require an account. The real Go backend is a separate,
authenticated approval relay. Real Android lockscreen rings, QR enrollment,
FCM, OAuth-based client enrollment and live end-to-end voice are **not yet
verified**. Do not connect consequential automations to this alpha.

The compiled Go program embeds the web assets. There is no mandatory Node,
Python, Redis, paid model, or telephony provider to run the relay. Go 1.27.5
is required to build from source. The alpha uses a private file-backed data
directory; it must not share that directory across several writers.

### Local development without a Railway account

From the project root:

```sh
go mod download
go test ./...
mkdir -p bin
CGO_ENABLED=0 go build -mod=readonly -trimpath -o ./bin/ringpermit ./cmd/ringpermit
```

Generate two independent local credentials. Do not reuse these for a public
host, put them in Git, or share the owner credential with an agent.

```sh
umask 077
export RINGPERMIT_DATA_DIR="$(mktemp -d)"
export RINGPERMIT_OWNER_TOKEN="$(openssl rand -hex 32)"
export RINGPERMIT_AGENT_TOKEN="$(openssl rand -hex 32)"
export RINGPERMIT_ADDR=127.0.0.1:8080
./bin/ringpermit
```

Open <http://127.0.0.1:8080/> for the web experience; run this on your own
computer if you want to view it locally. Check <http://127.0.0.1:8080/readyz>
before using the API. The generated tokens are only in your local process
environment. Provision an independent token in each client from a secret
manager or secure local configuration. HTTP on loopback is for development
only. Exposing a real instance requires HTTPS and a separate security review.

### API lifecycle smoke test

Use synthetic request text while testing. The agent token and owner token have
different scopes; the agent must never get the owner token. The example uses
a second terminal in which you provision the same temporary local tokens
without printing them.

```sh
base=http://127.0.0.1:8080
# Agent creates a request (JSON response contains its opaque ID).
curl -fsS "$base/api/v1/requests" \
  --config - \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: demo-1' \
  -d '{"title":"Approve draft?","description":"Fictional example","expires_in_seconds":120}' <<CONFIG
header = "Authorization: Bearer ${RINGPERMIT_AGENT_TOKEN}"
CONFIG
# Replace ID with the returned opaque ID. Owner decides explicitly.
curl -fsS "$base/api/v1/requests/ID/decision" \
  --config - -H 'Content-Type: application/json' \
  -d '{"decision":"approve"}' <<CONFIG
header = "Authorization: Bearer ${RINGPERMIT_OWNER_TOKEN}"
CONFIG
# Agent reads only its own request status; it cannot decide on your behalf.
curl -fsS "$base/api/v1/requests/ID" --config - <<CONFIG
header = "Authorization: Bearer ${RINGPERMIT_AGENT_TOKEN}"
CONFIG
```

This verifies the approval service, not phone delivery. If the request
expires, approval must fail closed. If creation might have succeeded, retry the same request with the same
idempotency key and payload; do not generate a new key for the same action.
Cancel only when the intended request itself should be withdrawn.

### Independent local process test

The following optional development check uses Python 3 standard library only
(to run the tests, not the service). It creates temporary synthetic credentials
and private storage, binds a disposable loopback listener, then verifies auth
separation, replay protection, one-time human decisions, expiry, persistence
after restart, and unauthenticated MCP/A2A rejection.

```sh
python3 deploy/smoke.py ./bin/ringpermit
```

### Local Docker

The Dockerfile builds the embedded UI and Go binary from pinned Go modules,
then copies only the executable into the runtime image. A minimal Alpine
runtime provides certificates and an initialization entrypoint to handle
a fresh volume without running the application as root.

```sh
docker build -t ringpermit:alpha .
docker volume create ringpermit-data
# Generate independent tokens as above, then pass their ENV NAMES only.
docker run --rm --name ringpermit \
  --publish 127.0.0.1:8080:8080 \
  --mount source=ringpermit-data,target=/data \
  --env RINGPERMIT_OWNER_TOKEN --env RINGPERMIT_AGENT_TOKEN \
  --read-only --tmpfs /tmp:size=16m --security-opt=no-new-privileges \
  --cap-drop ALL \
  ringpermit:alpha
```

Fresh Docker named volumes normally inherit the image directory's owner. If
the mounted path isn't writable by UID/GID 65532, stop and initialize the
dedicated volume ownership using your platform's supported method. Do not
make the directory world-writable. The built-in entrypoint can initialize
only `/data` when deliberately started with UID 0, then drops privileges to
65532; it never recursively modifies foreign files. Docker container/volume
verification is a release gate, not a claim that every host is supported.

## Railway: optional self-host path

The project ships a Dockerfile and a **not-yet-published** [template recipe](../deploy/railway-template.md).
There is no template launch URL yet. Don't use a fake Deploy button.
Use a dedicated Railway project; don't link an existing website or unrelated
service. Start with the Free plan or a trial if available, attach a persistent
volume at `/data`, configure the generated HTTPS domain (the server may derive its A2A base URL from Railway's trusted `RAILWAY_PUBLIC_DOMAIN` or explicit `RINGPERMIT_PUBLIC_URL`), and select the
`/readyz` healthcheck. The template generates role credentials separately.

The [current Railway Free plan](https://docs.railway.com/pricing/free-plan)
provides up to $5/month in usage credits and does not need a card; it sleeps
idle services and stops them when credit is exhausted. A new eligible account
may receive a one-time $5 trial up to 30 days. Infrastructure usage is
variable; never promise an always-on free phone relay. A paid plan would
need explicit owner approval. Do not use repeated artificial traffic to bypass
idle limits. The no-account `ssh railway.new` option is useful for an
ephemeral sandbox, not a persistent approval service.

Prefer the modern [Railway Infrastructure as Code](https://docs.railway.com/infrastructure-as-code)
or the template composer. Legacy `railway.toml` doesn't configure new
services and is being retired. The optional configuration in
[`deploy/railway.ts`](../deploy/railway.ts) is a recipe, not applied or
verified against an account. No deployment has been created for this project
by this documentation.

### Deployment verification checklist

- Confirm exactly one replica, the dedicated volume and the correct project.
- Confirm the deployment reaches terminal success and healthcheck returns 2xx.
- Confirm HTTPS and that the app listens on the platform-provided `PORT`.
- Run unauthenticated/wrong-role tests and prove the owner credential is never
  in page assets, logs or the agent configuration.
- Create a fictional request, restart the container, verify the request is
  preserved and an expired request remains non-approvable after restart.
- Verify storage ownership, backup/export/recovery and runtime UID 65532.
- Verify one-click template secrets are independently generated per instance.
- Only after actual successful test deployment and security review publish the
  real template link. Record its commit, environment and test evidence.

## Real Android notifications and voice

This is a future gated release milestone. It requires a matching Firebase
project and Android application configuration, private server authorization
for FCM, device enrollment with a one-use expiring pairing code, operator
control over allowed agent scopes, and a live Android notification permission
and lockscreen ring test. Set up credentials with the owner in secure
secret-manager UI; never put service-account JSON or keys in this repo, an
APK, screenshots, chat, templates, examples or public UI.

Use a registered device to test offline/foreground/lockscreen notification,
expired requests, denied request, duplicate retry, canceled task and restart.
A success claim requires documented evidence of actual phone receipt and
explicit voice/text reply reaching the authenticated requestor. Reliable push
is network- and OS-dependent; measure rather than claim instant delivery.
