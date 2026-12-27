# Optional private completion connector

Disabled without PLUGIN_OAUTH. No Wrangler bindings, IdP, ChatGPT installation or automatic task trigger are provisioned. The existing /mcp uses the original agent protocol. Only /plugin/mcp accepts the separate OAuth access token. No owner or agent bearer belongs in a plugin, browser, redirect, tool argument, or log.

## Future setup after owner approval

1. Use a dedicated OAuth 2.1 authorization server with HTTPS discovery, an authenticated owner identity, explicit consent and a predefined OpenAI client. Require authorization code with S256 PKCE, exact current host redirect URI allowlisting, state, one-use short-lived codes and exact RFC 8707 resource at authorization and exchange. Disable arbitrary registration, other users, implicit grants and unattended client credentials. The IdP handles sign-in, code storage, grant revocation and any refresh rotation. No IdP runs in this Worker.
2. Require ES256 signed at+jwt bearer access tokens with iss equal to the configured HTTPS origin (no path or trailing slash), sub matching the enrolled immutable subject, client_id matching the predefined client, a single aud equal to the full Worker origin plus /plugin/mcp, exact scope ringpermit.notify, integer iat and exp at most 300 seconds apart. Pin the IdP public key from authenticated administrative configuration. Coordinate key changes with the owner. Other token formats and issuer URLs require additional integration. Confirm this profile and the chosen host's client support before enabling.
3. Future encrypted Worker binding PLUGIN_OAUTH is a JSON string. Illustrative invalid values follow. Never store real identifiers in the repository. Keep request body and authorization logging disabled and apply edge request limits.

    {"origin":"https://worker.invalid","issuer":"https://issuer.invalid","subject":"OWNER_SUBJECT","client":"CLIENT_ID","publicKey":{"kty":"EC","crv":"P-256","x":"PUBLIC_X","y":"PUBLIC_Y"}}

4. Pair the device, register FCM and verify sender readiness separately. From a trusted server-side owner client only, POST /mobile/plugin-consent with JSON {"enabled":true} under existing owner authentication. Never use the agent or plugin to enroll. Wait until the next clock second before obtaining a new OAuth token. Tokens issued before enrollment cannot send. Disable with {"enabled":false} and revoke the IdP grant. Device unlink, revoke and re-pair also clear consent. IdP revocation alone can leave an issued JWT valid for up to five minutes. Local disable blocks new sends immediately but cannot recall an already submitted notification.
5. Only after explicit user consent, configure the HTTPS /plugin/mcp URL with OAuth in a supported host. POST without a token advertises /.well-known/oauth-protected-resource/plugin/mcp. This endpoint expects a server-side host with no Origin header. Verify initialization, tool selection, confirmation and delivery independently. No native Dot calling, scheduler, speech or delivery receipt is implied.

## Behavior and tests

notify_completion accepts only idempotency_key (a fresh UUID per completion, reused for retries). It creates a fixed two-minute acknowledgement request. A decision neither executes work nor grants a callback. FCM receives only an opaque request ID as data. provider_accepted means submission only. Rejection or failure cancels a still-pending request. Duplicate keys never trigger another attempt, including after uncertain failures. A crash can leave a pending request until expiry. One fresh request per minute and at most 100 per pairing count against the existing 1,000-row ledger. No automatic deletion or retry. Monitor capacity before use.

Run npm ci, npm test and node upgrade-check.mjs from this directory. The test-only loopback IdP uses MCP SDK authorization and token handlers with a simulated consenting identity and disposable signing material. Miniflare intercepts FCM. These tests cannot validate a real identity service or ChatGPT installation.

References: [OpenAI authentication](https://developers.openai.com/plugins/build/auth), [connection](https://developers.openai.com/plugins/deploy/connect-chatgpt), [custom MCP](https://developers.openai.com/api/docs/guides/custom-mcp-server).
