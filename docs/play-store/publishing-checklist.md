# Publishing PennyPeak on Google Play (Trusted Web Activity)

PennyPeak is an installable web app (manifest, service worker, maskable icons). Play accepts it as a Trusted Web Activity, an Android wrapper with no browser bar.

## Needs from the owner first

1. **A domain.** Decided: `pennypeak.mijakforge.com`. The TWA is tied to one web address, so keep it: changing it later means a new verification and a new package.
2. **A Google Play developer account** (one-time fee; personal accounts must complete identity checks, and new personal accounts must run a closed test with at least 12 testers for 14 days before production access. Check the current rule in Play Console).
3. **A contact mailbox on the domain**, for the listing and the privacy policy.

## Steps

1. Point the domain at the Vercel web project (done: https://pennypeak.mijakforge.com is live); set the API URL variable if the API moves to a domain too.
2. Generate the Android package with Bubblewrap (`npx @bubblewrap/cli init --manifest https://pennypeak.mijakforge.com/manifest.webmanifest`) or PWABuilder. The Android project is in `apps/android` with package id `com.mijakforge.pennypeak` (decide once; it can never change). See `android-build.md`.
3. Create an upload key; enrol in **Play App Signing** (Play keeps the real signing key).
4. In Play Console → Setup → App signing, copy the **SHA-256 certificate fingerprint of the app signing key**.
5. Fill `assetlinks.template.json` with the package id and that fingerprint, and publish it at `https://pennypeak.mijakforge.com/.well-known/assetlinks.json` (a file in `apps/web/public/.well-known/`). Without it the app opens with a browser bar. Verify with Google's Digital Asset Links tester.
6. Store listing: text from `listing-en.md` and `listing-mk.md`; Data safety from `data-safety.md`; privacy policy and account-deletion URLs.
7. Graphics: icon 512×512 (use `icons/icon-512.png`), feature graphic 1024×500, 2–8 phone screenshots (see plan below), optional 7-inch tablet shots.
8. Internal test → closed test → production.

## Screenshot plan (phone, in order)

1. Home with the coach note and spending against plan
2. Coach: the biggest opportunity with its calculation
3. Month budget: planned against actual
4. Savings goal with the date you will reach it
5. What-if: moving a category and seeing the goal move
6. Scan a bill (before/after)
7. Financial health score
   Use demo data, never real names or amounts. Take them in English and Macedonian.

## Notes

- Web Push inside a TWA works through Chrome's notification permission; the in-app "Turn on notifications" flow needs no changes.
- Keep the web `manifest.webmanifest` `id` and `scope` stable after release.
