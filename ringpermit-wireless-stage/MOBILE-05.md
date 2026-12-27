# RingPermit private 0.5 candidate

This build requests consent for an external SIP callback. It cannot carry in-app speech. It does not use Android CallStyle for a pending permission request, launch a full-screen activity, or start a microphone from a push. The separate high-importance callback channel uses the system ringtone. Accept and Reject open a secure review activity with explicit confirmation after a fresh authenticated read. Standard approvals retain Review. The lock screen can show generic text subject to OS settings. No sound or timing is guaranteed.

## Private validation

Use the same signer as 0.4, com.ringpermit.demo and https://ringpermit-private-stage.shuklaabhay075.workers.dev with no trailing slash. The existing Android client validates the stage hostname pattern. The adapter pins this exact origin. Check owner auth independently before issuing a new five-minute invite. Preserve an existing pairing. In the app choose the matching ringpermit-dev Android client file and enable alerts. Never import a service account. Registration requires Play services, notifications enabled and Android 13+ runtime permission. Firebase auto-init starts only after opt-in. Recheck registration after a token change or network outage.

The Worker still needs an authorized sender with cloudmessaging.messages.create and a secure refresh mechanism for short-lived HTTP v1 access tokens. No credentials ship here. The data message has only a request ID. A network-constrained JobService reloads pending items under the device credential, using expedited work on API 31+ with normal scheduling fallback. Test while foregrounded, backgrounded, locked, offline, Dozing and with notifications denied. Verify ringtone settings, one alert per pending ID, no disclosure, explicit confirmation, stale action rejection, receipt and revocation. None of these physical checks has run.

## Outbound integration

A trusted host can bind agent_bridge.scoped_agent to its own verified principal, protected stage agent token and callback permission. Expose only submit and the returned receipt through authenticated tools. Reuse a stable job ID per request. Scope the receipt handle to that principal. The adapter prefixes identity and namespaces idempotency. The Worker still recognizes a single agent role. Never distribute the shared token to callers. Existing MCP tools do not grant Dot a runtime connection. There is no incoming audio channel here.

## Local evidence and remaining voice work

With the locked Node dependencies installed, run npm test, node push-test.mjs, python3 -B spool_test.py and bash check.sh as in README.md. The bridge test rewrites the HTTP transport to loopback only. It exercises both rejection and one-time approved callback claim into a temporary directory. python3 rtp_loopback.py uses FFmpeg to verify synthetic PCMU frames in both directions on loopback. It is independent of the APK and SIP system.

From android/ run Gradle 8.10.2 testReleaseUnitTest packageRelease with Android SDK 35 and the Robolectric API 35 instrumented jar in ../../runtime. The original signed test candidate predates the lint fixes. Its source is commit 2c7a348. The integration branch resolves eight errors and passes offline lintRelease and assembleRelease with 15 warnings. The updated release output remains unsigned. The private local signing key stays outside the tree.

Asterisk and registered rp-phone and rp-agent endpoints are required by the existing callback flow. There is no maintained SIP media stack in this APK. In-app voice requires an authenticated media endpoint, a maintained SIP client, call lifecycle and audio routing, microphone permission after visible user acceptance and appropriate foreground service support. Android's deprecated SipManager is not a suitable client. A registered app endpoint and real SIP/media negotiation must be verified before describing this as duplex calling.
