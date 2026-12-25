# RingPermit Android offline alpha

Native Kotlin + Jetpack Compose Material 3 prototype. It contains a fictional build agent, an incoming simulated request, review, an editable speech or typed reply, explicit approve/reject confirmation, timeout, and local receipt. It does not contact a relay, request Internet/microphone permission, use FCM, send a notification, make a call, or execute an action. System dictation (if installed) can use an external speech service with user consent; do not put private data into this fictional demo.

## Try locally

Open this folder in Android Studio; use compatible Android Gradle Plugin 8.8.2, Gradle 8.10.2, JDK 17 and installed SDK 35. Sync dependencies, then select an emulator or phone and Run. With a trusted Gradle 8.10.2 installation, run `gradle :app:assembleDebug`. This source tree intentionally does not ship wrapper executable/JAR or signing credentials. Android Studio can generate a wrapper if desired. No subscription is necessary for the offline demo.

The app source has **not** been compiled or tested on this cloud (Android SDK/Gradle unavailable). Build, screen review, accessibility review, permission denial and expiry/restart/device tests are mandatory before distributing an APK. Real phone pairing and agent connectivity remain unimplemented and are separate from this demo. See ../../docs/HUMAN-LAYER.md.
