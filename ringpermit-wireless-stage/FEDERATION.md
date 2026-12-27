# Keyless stage sender and release gate

This is an optional future configuration. The active wrangler.jsonc does not enable it. No live IAM access, account eligibility, quota, pricing or successful Google exchange has been verified. Stop if the account lacks beta eligibility, the setup requires billing, or IAM access is denied. Do not create keys as a workaround.

## Trust settings for an authorized administrator

Use [Cloudflare's Google Cloud guide](https://developers.cloudflare.com/workers/configuration/federated-credentials/google-cloud/) and [beta announcement](https://developers.cloudflare.com/changelog/post/2026-12-16-federated-credential-bindings/). Reconfirm the project number against ringpermit-dev before applying. Obtain ACCOUNT_ID from the personal Cloudflare account and WORKER_ID from the deployed ringpermit-private-stage Worker. Use the immutable Worker ID, never its display name, hostname or version ID.

1. Confirm the project is ringpermit-dev (658674980315), with FCM HTTP v1, IAM, Security Token Service and IAM Service Account Credentials APIs available. Confirm access to the exact Worker and its deployment pipeline is restricted to trusted code. Anyone able to deploy to this Worker could use its identity.
2. Use a dedicated global workload identity pool ringpermit-stage and one OIDC provider cloudflare-stage. Do not reuse a pool with other providers. Apply these exact settings after replacing both placeholders.

```text
Issuer     https://oidc.cloudflare.com/accounts/<ACCOUNT_ID>/federated
Audience   https://iam.googleapis.com/projects/658674980315/locations/global/workloadIdentityPools/ringpermit-stage/providers/cloudflare-stage
Mapping    google.subject=assertion.sub
Condition  assertion.sub == 'worker:<WORKER_ID>' && assertion.execution == 'deployed'
```

3. Keep the default audience shown above. Grant roles/iam.workloadIdentityUser on ringpermit-fcm-sender@ringpermit-dev.iam.gserviceaccount.com only to the following exact principal.

```text
principal://iam.googleapis.com/projects/658674980315/locations/global/workloadIdentityPools/ringpermit-stage/subject/worker:<WORKER_ID>
```

4. Verify that dedicated service account has only a custom sender role with cloudmessaging.messages.create on ringpermit-dev. No broad project role, pool-wide grant, Workspace delegation or private key. If the minimal role cannot be configured, stop for review.
5. Only in a separately approved change, merge the top-level array from federated.example.json into wrangler.jsonc. Keep the sole scope https://www.googleapis.com/auth/firebase.messaging. Do not set subject, target_url, remote development credentials or an audience override. Remove legacy credential bindings through approved change control before switching. A present FCM_GCP binding takes precedence, including when invalid. A failed bound fetch never falls back. No automatic protection against removing the binding while leaving a legacy secret configured.
6. Wrangler 4.177.0 parsed the example in an isolated dry-run. Verify the actual binding and trust separately before any authorized physical test. A successful dry-run does not establish provider support or push delivery. The sender never requests a raw federated token. The binding authenticates fetch to the fixed FCM project URL.

## Stage review and rollback

The Workers Builds root is ringpermit-wireless-stage. Use Node 24, npm ci, npm run typecheck and npm test. For the local upgrade gate, use a checkout with full history through b813da92100c82c6f5451b9b7c9e41c9247b0a6c and run node upgrade-check.mjs after npm test. The gate reuses a temporary SQLite directory through old, candidate, old and candidate boots. It never reads a deployed namespace.

Before a reviewed fast-forward, recheck the remote SHA, deployed version and unmodified name, workers.dev routing, RELAY binding, RingPermitStore class, v1 SQLite migration and existing secret names. Keep the previous Cloudflare version ID for rollback. Never delete or replace the namespace. Keep federation out of this initial compatibility release. No alpha or custom-domain changes.

For rollback, stop new voice offers and allow active sessions to expire. Restore the previous Worker version against the same binding and verify readiness. Rollback does not undo SQLite writes. The old code ignores additional voice and cooldown records. Original approvals remain usable on 0.4. It cannot answer voice. Neither a healthy Worker nor a mock proves an installed device is paired.
