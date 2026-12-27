# Local WebRTC audio test, Android 0.6

The paired staging screen has a separate Local audio test button. Existing callback notifications still open a decision screen. They never open the lab. A test is not a remote call, a callback grant or a conversation with an agent.

The non-exported activity starts idle. Tap Answer local test, confirm the device credential and allow microphone access. A current Android System WebView with WebRTC and a secure device lock are required. The page runs from the APK with WebView network loads disabled. Two same-page RTCPeerConnections exchange SDP and ICE candidates directly in memory with no signaling server or STUN/TURN configuration. The browser negotiates media encryption. One track carries microphone input to the local fixture and the other returns a quiet synthetic tone. No audio is saved. The screen reports packet reception only.

Device authentication applies to one foreground session, with a one-minute deadline from acceptance and at most 30 seconds of active testing. Hang up, focus loss, backgrounding, microphone permission loss, media failure or timeout ends the session. Android destroys the WebView on teardown. A remote Worker pairing revocation is not a signal to this offline test. No Worker token or remote identity participates. Real calls still need authenticated remote signaling, peer identity, transport, revocation and device testing.

## Separate checks

- Run python3 audio_test.py in this directory with Playwright and Chromium at /usr/bin/chromium. It routes the bundled page in memory, uses synthetic audio only, and checks inbound packet counts and decoded energy on both peers, termination, timeout and microphone denial.
- Run Gradle 8.10.2 testReleaseUnitTest packageRelease with SDK 35 and the Robolectric runtime described in ../MOBILE-05.md. AudioLabTest checks native lifecycle gates with simulated activity states. LauncherTest checks notification behavior. Neither proves physical lock-screen delivery or WebView microphone behavior.
- Run ../check.sh from its directory for the local decision race and Java HTTPS receipt. These are approval checks only.
- On a disposable Android device with synthetic pairing, separately verify signature-compatible installation over 0.4, preservation of the vault, locked-screen redaction, one decision receipt, no microphone before acceptance, permission denial, tone playback, microphone activity and release on hang-up, lock, revocation and expiry. Do not use a live staging account.
