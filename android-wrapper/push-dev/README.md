# HNL QLTC independent Android push candidate (DEV only)

This path is NOT the existing manually built Windows/WebView APK or the existing
DEV/PROD GitHub APK workflow. No production manifest, package rewrite, signing
or delivery is changed. It is a separate Gradle debug-only candidate with
application ID `com.qlct.app.dev`, Java namespace `com.qlct.app`, verified
DEV Firebase Android app ID `1:1036808734475:android:9a87131f06a8745d93840e`.
No APK/runtime or live delivery is claimed by staging alone.

## Build / prerequisites

JDK 17, Gradle 8.9, Android SDK 35, Python 3 with Pillow, access to Google Maven
and Maven Central. Supply a developer-provided **DEV-only** Google Services
configuration (never the PROD config). It is not fetched by these scripts;
the script validates project number/id, exact package+Firebase app ID,
and requires a single client. Keep the configuration and generated output
out of the repository.

```sh
python prepare.py /path/to/authorized/dev-only/google-services.json
gradle --no-daemon :app:assembleDebug
sh test.sh
```

Staging copies original Java/manifest/resources and creates the separate splash
assets, preserving original methods and legacy wrapper. If the two wrapper
injection anchors change, staging fails rather than silently editing.
This push-only candidate uses a read-only offline fallback notice (no PROD/unchecked dist embedded); full offline data/workflow remains in the original manual wrapper. Candidate output is `app/build/outputs/apk/debug/app-debug.apk`; deliberately
debug only. This package shares the existing DEV application ID, so install
only on an isolated test device with explicit approval. No TEST or PROD
installer is overwritten.

## Browser/native bridge

Only the exact `https://hnl-qltc-dev.web.app` origin, top-level frame, on Android
WebView versions supporting WebMessageListener. No arbitrary JSInterface on
third-party frames, no local/file or alias origin and no auto token startup.
Web UI must keep automatic opt-in OFF and use authenticated verified UID and
project. JSON messages via `window.HnlAndroidPush.postMessage(JSON.stringify(m))`.
Response through `window.HnlAndroidPush.onmessage`, JSON object in `evt.data`.
Every request contains a unique `requestId`, response echoes it.

* `{op:'identity',uid}`: synchronize verified active account, clears old local
  scopes and notifications on change; uid='' clears. Call after Firebase Auth
  confirmation and before any registration or click resolving.
* `{op:'prepare',uid,projectId,groups:[...]}`: only user initiated. Revokes the
  prior local grant; native confirmation dialog, runtime permission if Android
  13+, then explicit registration on permitted device. When permission is
  newly requested the status is PERMISSION_REQUESTED_RETRY; the user clicks
  enable again, no background permission or implicit opt-in. TOKEN_READY
  contains data `{token,deviceId,nonce}`. Keep token and nonce in memory and
  do not log. Seven exact group IDs; empty applies revoke, not all.
* Send authenticated `PUT /v1/device/subscription` with
  `{projectId,deviceId,groups,token,platform:'android'}` to approved DEV gateway.
  Only after verified HTTP success / `ok:true`, send
  `{op:'ack',uid,projectId,nonce,serverConfirmed:true}`. Native checks pending
  account/project/nonce and current token, then stores local grant and responds
  ACTIVE. No ack if server fails, cancels or pending identity changed.
* `{op:'revoke',uid,projectId}`: synchronously clears local scope before
  authenticated remote revoke; response data contains {deviceId}. Web handles retry if offline.
* `{op:'logout'}`: clears device local account, grants, receipts and tray
  notifications before Firebase token deletion (best effort). Web must call
  immediately, including offline, and revoke remote registrations when possible.
* `{op:'takeEvent',uid}`: after auth, obtains only opaque eventId, if recently
  accepted under the current local grant and identity. Web must resolve through
  authenticated gateway and live role/membership before navigating. Never
  navigate using a payload URL. Unknown event, logout, revoke, and different UID
  return empty object.

Data-only FCM shape is exact `{eventId,group,environment,deliveryKey}`, where
deliveryKey is SHA-256 of UTF-8 JSON array [uid,projectId,deviceId]. Local store
only keeps UID/scoped groups/receipt metadata, never token. Rotation clears
all grants but retains active UID, requiring re-registration. Explicit local
revocation immediately cancels tray notifications; backend must send only
data messages (notification payloads would bypass native service on Android).
Receipts suppress duplicates for one day; event detail always RBAC-resolved.
Notification channels use high importance, sound and vibration by default,
subject to device/user channel settings. No background service/polling loop.

## Required acceptance (not represented by source-only checks)

- Compile real Gradle debug with registered DEV config, inspect manifest,
  verify package / signing / no automatic notification token registration.
- Emulator/real-device Android 12, 13, 14+: default-off install, explicit
  permission denial and grant, cancel and retry, partial groups, offline
  revoke/logout, token rotation, stale/duplicate/cross-user messages, click
  after process death and server-side RBAC revocation; verify OS heads-up/sound.
- No live send or registration test to real staff until approved DEV test
  account and gateway live transaction are available. No PROD mutation.

References: [Android origin-scoped messaging bridge](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge)
and [FirebaseMessaging auto-init/token API](https://firebase.google.com/docs/reference/android/com/google/firebase/messaging/FirebaseMessaging).
