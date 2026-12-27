# Staging voice alerts, Android 0.8

This branch has three separate flows. Existing approval and external SIP decisions are unchanged. Local audio test uses a tone on one device. Check for voice call looks for an agent offer on the paired staging Worker. A paired phone can also receive an expiring Firebase invitation. There is no Dot runtime integration, automatic answer or production deployment.

The signed-in host must authorize the particular caller and the use of voice before invoking voice_agent.reserve_voice with the staging agent credential. Keep the resulting callable private to that one trusted session. Its only operations are offer, poll and end. The singleton Worker authenticates one agent role, not individual people. Do not share credentials with a browser or expose the callable on a public server. A trusted host can bind that callable as agentSignal(op, sdp) on the bundled voice.html page inside an isolated browser context. Load only this asset, prevent navigation, use an explicit user gesture before granting audio input, and end on host disconnect. The adapter provides signaling only. It does not provide a voice model or an authenticated Dot connection.

On a paired device, tap Check for voice call during the offer window. Decline or choose Answer voice call, authenticate to Android and grant microphone permission. The non-exported activity only loads the bundled page. Its bridge pins the paired staging origin, device token, session ID and operations. A failed preflight stops before microphone acquisition. No request or approval payload is treated as a call. The foreground lab remains available separately.

## Incoming alert and deployment requirements

Installed 0.4 cannot answer voice. A future upgrade needs the same app ID and signing certificate, a higher version code and a verified in-place pairing test. This branch builds an unsigned 0.8 candidate. It has not been sent to a device.

Use only the separate stage Worker and its existing SQLite binding within Workers Free limits. Keep the Android client on the matching ringpermit-dev Firebase project, enable FCM HTTP v1, grant notification permission, enable alerts and register the device through the paired app. Only import Android client configuration. Sender authorization belongs on the server. Grant only cloudmessaging.messages.create and securely refresh the short-lived OAuth access token used by FCM_ACCESS_TOKEN. This project does not automate refresh. Firebase Cloud Messaging itself is no-cost. Do not enable billed services. Verify limits and access before deployment.

The first accepted offer queues at most one HTTP v1 send. Identical retries never enqueue a second send. The paired device has a 60-second alert cooldown. Agents must inspect alert on offer and poll. sender_missing, device_unregistered, rate_limited, expired, send_failed and provider_rejected indicate no confirmed acceptance. queued and provider_accepted do not prove delivery or an answer. Manual foreground pickup remains available. Worker interruption can lose a queued send. No exactly-once delivery guarantee is possible.

Data contains only voice_id and expires_ms. Android schedules a network job and checks the authenticated incoming record before posting a private high-importance call-category notification. Review opens a non-exported screen, without microphone capture. Explicit answer, device authentication, runtime permission and a fresh session check precede microphone acquisition. An already posted alert can remain until timeout after cancellation. Stale offers cannot be answered. System settings and job delays can suppress ringing. No full-screen launch.

A task-completion event must come from a trusted host with separate user authorization. A completion message is not a voice offer. Do not fabricate an offer to trigger a ringtone. The host needs a live answering peer, a stable event deduplication key and an authenticated runtime connector. These are not provided by Worker health checks.

Run node push-test.mjs after npm test for the intercepted sender, duplicate, cancellation, cooldown and rejection cases. Android VoiceAlertTest uses the Firebase SDK handler with synthetic data and a fixture for the fresh response. It does not establish physical delivery.

## Wire contract

Send JSON POST requests with Authorization Bearer over HTTPS. Agent uses /mobile/voice-agent and paired device uses /mobile/voice. Owner cannot signal. No request selects a remote signaling URL.

1. Agent sends {"op":"reserve"} for a server-generated one-use ID. Only one reservation can exist. On lost reservation reply let the lease expire. Agent sends offer with id and sdp after ICE gathering. Only one sendrecv audio section is accepted. No external STUN or TURN is configured.
2. Device sends incoming to discover an unanswered ID. Both parties use poll with id. Poll returns the other party's SDP and answered flag. The device posts answer with id and sdp after explicit acceptance. ICE candidates travel in the SDP. Identical retries are idempotent. Changed duplicates fail. The Worker is trusted with SDP and network metadata. Never log it.
3. Offer window is 45 seconds. Initial agent lease is 15 seconds. Renew by polling about every 1.5 seconds. A missed 12-second lease or 30 seconds after first answer invalidates the session. An interrupted client may resume polling the same live ID within its lease. No renegotiation or automatic microphone restart. Reconnect after failure needs a fresh reservation and consent.
4. Either side sends end with id for cancel, decline or hang-up. Pairing revoke/unlink clears the session. The next poll fails and participating clients must close their tracks. This is cooperative teardown, not server interception of direct media. Expired state is discarded on subsequent signaling access. Until then one bounded record can remain in the existing SQLite mobile table. There is no new binding or migration.

## Local verification

Use an isolated Python 3.12 environment with pip install -r voice-test-requirements.txt. From this directory run npm ci, npm test and bash voice_check.sh. The harness uses disposable roles and local workerd. Two separate aiortc processes use loopback-only sockets and normal ICE, DTLS-SRTP and audio codecs. They send different synthetic frequencies and check decoded samples from the opposite end. No media or SDP is recorded. The phone process models the device protocol, not Android WebView.

In android/ run python3 voice_page_test.py and python3 audio_test.py with Playwright and Chromium installed separately. The former checks signaling failure and release. The latter is the independent local lab. Use the offline Android setup in MOBILE-05.md for testReleaseUnitTest and packageRelease. Check that assets/voice.html in the unsigned APK matches the source.

The managed test browser disallows non-proxied UDP. A real browser-to-phone call, microphone routing, install-over, pairing persistence and physical hang-up/revoke still need verification on disposable devices. Direct ICE depends on network reachability and can disclose endpoint addresses to the other peer. No NAT traversal guarantee. Do not distribute this prototype as a working phone service.
