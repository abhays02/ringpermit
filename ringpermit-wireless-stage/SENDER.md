# Stage sender authorization

The Android app and Worker have different credentials. Android uses its Firebase client configuration and registers its FCM device token after opt-in and pairing. Only the server can authorize HTTP v1 sends. No IAM resource or credential is created by this source.

## Prefer keyless when available

On a trusted Google runtime, prefer an attached, dedicated service account and the Admin SDK or Google Auth library using [Application Default Credentials](https://firebase.google.com/docs/cloud-messaging/auth-server). An external runtime can use [Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation) only with a verifiable workload identity, restricted trust and a configured token exchange. The preferred Worker option is the [Cloudflare federated credential binding](FEDERATION.md). It is implemented but not enabled. No live trust has been established. A build-time GitHub identity does not establish runtime identity. This adapter does not discover ADC, run a metadata client, accept arbitrary OIDC assertions or implement a keyless broker.

## Legacy options only when the federated binding is absent

Use the existing staging Worker only. No new paid provider is required by this code. Leave both optional variables absent until appropriate authorization exists. Do not create a key to work around IAM denial or an organization key policy.

- Renewable mode accepts one encrypted runtime binding named FCM_SERVICE_ACCOUNT_JSON. It must be a Google service account JSON for ringpermit-fcm-sender@ringpermit-dev.iam.gserviceaccount.com, project ringpermit-dev. This is a required identity convention, not evidence the account exists. Require a dedicated sender with only cloudmessaging.messages.create on that project. Have an authorized administrator verify effective IAM permissions separately. The Worker cannot inspect grants. Never use a default admin account.
- This mode requires type service_account, project_id, client_email, a 40-character lowercase hexadecimal private_key_id, an RSA PKCS#8 private_key of at least 2048 bits and the exact Google token_uri. Keep any approved key solely in controlled secret storage. Never put it in build settings, source, logs, browser JavaScript, a chat or an APK. Rotate or revoke through the authorized administrator. Renewing access tokens does not rotate a private key.
- Manual mode accepts only FCM_ACCESS_TOKEN, an explicitly supplied short-lived bearer for controlled testing. It cannot renew or determine IAM grants. Providing both bindings disables sending. There is no fallback from a failed exchange to a static token.

## Legacy limits and evidence

The Worker uses WebCrypto RS256 and the [Google service-account JWT bearer flow](https://developers.google.com/identity/protocols/oauth2/service-account). Assertions last five minutes and request only https://www.googleapis.com/auth/firebase.messaging. The exchange URL is fixed at https://oauth2.googleapis.com/token and the only delivery target is https://fcm.googleapis.com/v1/projects/ringpermit-dev/messages:send. Both calls have five-second deadlines and never follow redirects. The OAuth response is limited to 16 KiB.

A single in-flight exchange serves concurrent sends in one Durable Object instance. Access tokens live in memory only. The next send renews within 60 seconds of expiry. Exchanges fail closed on malformed responses. Exchange failures, authentication rejection, throttling, network errors and server errors trigger 30 to 300 seconds of exponential backoff per instance. Eviction clears cache and backoff. No send is retried automatically. Pairing, destination, lifetime and pending state are checked again after renewal. The existing sender flag describes configuration only. Neither it nor public readiness proves authorization, actual pairing or device delivery.

Run npm test for generated in-memory RSA fixtures, a simulated clock and intercepted workerd traffic. Run node push-test.mjs for the manual path and intercepted approval and voice payloads. No live Google access is required for these tests. Physical verification still requires an authorized sender, verified deployed build, independent pairing confirmation, device registration and an explicitly authorized test. Android 0.4 cannot answer a voice call.
