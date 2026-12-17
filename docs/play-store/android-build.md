# Android build (Trusted Web Activity)

`apps/android` is a thin Android shell that opens https://pennypeak.mijakforge.com full screen (ADR-041). There is no app code in it: every web deploy reaches Android users at once. Package id: `com.mijakforge.pennypeak` (permanent once uploaded).

**Why a Trusted Web Activity and not Capacitor.** The web app already works as an installable app, and people who keep data on their device store it in the browser's database (ADR-060). A Trusted Web Activity runs in Chrome, so that storage, the service worker, the camera scan and Web Push behave exactly as on the site, and there is nothing to keep in step. Capacitor would run the site in a separate WebView with its own storage (a second copy of the on-device data, push needing native plugins) and a second codebase to maintain. Trade-offs of the shell: it needs Chrome (or another browser with Trusted Web Activity support) on the phone, and on-device data is cleared if the person clears Chrome's data for the site (the privacy policy says so).

## Build (CI, no Android tooling on your computer)

1. GitHub → Actions → **Android** → Run workflow (it also runs on changes to `apps/android`).
2. Download the artifact `pennypeak-android-unsigned`: `app-release.aab` (unsigned) and `app-debug.apk` (debug-signed, for trying on a phone).

## Sign it (stays on your computer)

1. Create the **upload key** once, and back it up (password manager plus a copy off the computer). Losing it means a support request to Google to reset it:
   `keytool -genkeypair -v -keystore pennypeak-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
2. Sign: `jarsigner -keystore pennypeak-upload.jks -sigalg SHA256withRSA -digestalg SHA-256 app-release.aab upload`
3. In Play Console, create the app, enrol in **Play App Signing** (default for new apps) and upload the signed `.aab` to Internal testing.

## Digital Asset Links (removes the browser bar)

1. Play Console → Setup → App signing → copy the **SHA-256 certificate fingerprint of the app signing key**.
2. `node apps/android/scripts/write-assetlinks.mjs "AA:BB:...:FF"` writes `apps/web/public/.well-known/assetlinks.json`. Commit and deploy.
3. Check: https://pennypeak.mijakforge.com/.well-known/assetlinks.json returns the JSON, then install from the Internal testing link: no address bar means it worked.

Each new upload needs a higher `versionCode` (CI passes the run number).
