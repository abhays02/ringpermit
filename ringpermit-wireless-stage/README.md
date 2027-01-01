# RingPermit wireless stage for Android 0.4

The project directory is ringpermit-wireless-stage. The signed app only allows https://ringpermit-private-stage.<personal-subdomain>.workers.dev without a trailing slash. No alpha URL, other Worker name, redirect or alternate host works. The app posts {} to /mobile/pair with the invitation as bearer. It saves the returned device secret for /mobile/requests, /mobile/requests/{id}/decision, /mobile/push and /mobile/unlink. Never enter owner or agent credentials into Android.

## Reproduce locally

Use Node 24.22.3, Python 3, OpenSSL, JDK under ../jdk, org.json under ../json-20240303.jar and loopback port 443 for the TLS test. Run with an empty private HOME, PATH and no cloud credentials. Install with npm ci. All tokens in tests are synthetic.

    python3 verify-apk.py ../RingPermit-Stage.apk ../android-15/apksigner
    npm test
    node_modules/.bin/esbuild src/mobile.ts --bundle --platform=node --format=esm --outfile=.test-dist/mobile.mjs
    node expiry.mjs
    node push-test.mjs
    python3 -B spool_test.py
    bash check.sh
    WRANGLER_SEND_METRICS=false node_modules/.bin/wrangler deploy --dry-run --outdir .home/dist

Expiry uses SQLite and a simulated clock. The socket test uses workerd and compiles Relay.java with a synthetic Java device using local verified HTTPS. APK fingerprint and DEX checks are separate from this JVM test. Push is intercepted. No Asterisk service is involved.

## Live gate, not performed

Confirm the exact personal 075 account, active Workers Free plan, workers.dev subdomain and absence of ringpermit-private-stage and conflicting resources in that account. Stop if occupied. Use a fresh expiring account-only Workers Scripts Write credential via secure deployment binding, with the verified account ID supplied separately. No zone, DNS or billing access. Do not reuse existing cloud variables. Never target ringpermit-edge. Config creates only the new service and its own SQLite RELAY namespace with no external script binding.

After these checks deploy once from this directory with node_modules/.bin/wrangler deploy. The unconfigured service fails closed. Provision fresh distinct 64-hex RINGPERMIT_OWNER_TOKEN and RINGPERMIT_AGENT_TOKEN as encrypted Worker secrets via private dashboard. Keep separate copies in the owner's vault and agent secret store respectively. Leave FCM_ACCESS_TOKEN unset. Verify the deployed version, exact origin and binding in the dashboard. GET /healthz and /readyz must return 200. Check unauthenticated mobile access fails, agent invite fails 403, owner GET /mobile/status returns paired false. Do not use the legacy staging.py CLI or run SIP. On a private unrecorded owner terminal run python3 owner.py only after verification. Type the displayed invitation directly on the phone. A replacement invalidates the old invitation. Confirm paired true via owner status. Owner POST /mobile/revoke clears pairing, pending invitation and grants.

## Delivery boundaries

Only an authorized outbound agent client can POST /api/v1/requests with agent bearer, JSON title, expires_in_seconds and unique Idempotency-Key, then GET /api/v1/requests/{id}. Dot has no provisioned persistent connector here. This edge has MCP but no A2A support. Foreground Android polls every ten seconds. Background wake requires the matching ringpermit-dev Firebase Android configuration for com.ringpermit.demo, Play services, notification permission, device registration and a securely refreshed short-lived FCM HTTP v1 sender access token with cloudmessaging.messages.create. Sender presence does not establish delivery. See [sender authorization](SENDER.md) for optional server-side renewal and manual testing.

POST /mobile/claim is an authenticated one-use agent claim for the exact SIP request title after device approval, valid up to 30 seconds. It does not dial. Private Asterisk, configured PJSIP endpoints, a trusted local bridge and explicit separate call authorization are required. No incoming Dot voice channel exists here.

## Persistent agent conversation (candidate)

See [Chat wrapper and skill contract](CHAT.md) for the opt-in paired Android chat, scoped agent adapter, and verification boundaries. Existing task replies and voice/SIP flows are separate.
