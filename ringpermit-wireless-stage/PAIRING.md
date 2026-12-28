# One-use private stage pairing

Review feature/owner-pin against 29df40927de7e2174c1f4a19f419341aa76129f4. Confirm the active version, rollback target (reported 8bc5374c), branch head, existing secrets and RELAY namespace in Workers Builds before release. Do not change bindings or migrations. After separate approval fast-forward only stage/wireless using its existing build and deploy jobs, root ringpermit-wireless-stage. Verify health, readiness and /owner before enabling. Do not log request bodies or responses. No OAuth, Google sign-in, FCM or new APK is required for pairing.

Only Abhay should enter PAIRING_ACCESS in ringpermit-private-stage Settings > Variables and Secrets as an encrypted runtime secret. Use one JSON object with fields:

- id (string) of 3–64 ASCII letters, digits, dot, underscore or hyphen.
- pin (string) from a password manager. Use 32 random alphanumeric characters. Validation requires 20–128 printable non-space ASCII characters with letters, digits and 12 distinct characters. Never reuse an existing password or token.
- expires (number) in Unix seconds, e.g. current time plus 1800 seconds. The expiration must be in the next 24 hours and later than any previously consumed expiration.

Never put these values in chat, Git, logs or build variables. A successful authentication consumes the expiration even if already paired. Five wrong attempts lock this singleton for 30 minutes across restarts, including after rotation. An attacker can cause temporary lockout. Disable access by removing the secret when done. A replacement needs a fresh passphrase and later expiration. No registration, device lookup, revocation, approval or call permissions are granted by this credential.

Open https://ringpermit-private-stage.shuklaabhay075.workers.dev/owner personally. Enter ID and passphrase and press Create once. Enter the displayed Worker URL (without /owner) and the single-use lowercase code in RingPermit within five minutes. Hiding a code does not revoke it. Do not remove a working pairing. A pending invite uses the existing device protocol and replaces any older pending invite.

On signed 0.9 keep the app foregrounded. During an authorized agent offer tap Check for voice call, Answer and grant microphone permission. Verify intelligible audio in both directions and hang-up on a real device. See VOICE.md for the caller requirements and 30-second cap. No automatic Dot caller or NAT relay is provided.

Local checks after npm test: python3 pin_browser.py, node upgrade-check.mjs --active, node upgrade-check.mjs, node push-test.mjs and sh voice_check.sh. The Chromium test routes requests into Miniflare. The --active baseline is the reported source commit, not a live version query. The optional pairing_guard table holds counters and expiration only. Roll back to the verified prior version without deleting SQLite state. Rollback or disabling the PIN does not invalidate a pending five-minute invitation.
