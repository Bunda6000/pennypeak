# ADR-041: Installable app with an offline screen

**Status:** Accepted · **Date:** 2026-12-10 · Amended by ADR-061: people who keep their data on their device also get a stored copy of the app.

**Context:** PennyPeak is going to Google Play as a Trusted Web Activity (a thin Android shell that opens the live site). Phones and the shell need the site to be an installable web app: a manifest, icons and a service worker. Service workers that store pages and scripts keep showing an old version of the app after a deploy, and every change to the app must show up straight away.

**Decision:**

- `public/manifest.webmanifest`: name and short name PennyPeak, `start_url` and `scope` `/`, `display: standalone`, the light theme colours (`#faf6ea`). All paths start at the site root and name no host, so the same files work on any domain (the own domain that the Play release needs comes later).
- Icons are drawn from the in-app `Logo` (the house in a rounded dark square): `icons/icon-192.png` and `icon-512.png` (purpose `any`), `icons/maskable-192.png` and `maskable-512.png` (full bleed, the house inside the safe zone), `apple-touch-icon.png` (180 px), `favicon.ico` and `favicon.svg`. To change the logo, replace these files.
- `public/sw.js` handles page loads only. It always goes to the network (with navigation preload, so it adds no wait) and, when the network fails, answers with `public/offline.html`. That page is the only thing it stores. Scripts, styles, pictures and API calls are never intercepted or stored. The offline page carries its own logo, styles and texts in the four languages, follows the saved theme and language, and reloads when the connection is back.
- The worker is registered from `src/serviceWorker.ts` after the page has loaded, in built apps only, with `updateViaCache: 'none'`. `vercel.json` serves `sw.js` with `Cache-Control: no-cache, no-store, must-revalidate`, and the manifest and offline page with `no-cache`, so a changed worker is picked up on the next visit.
- The manifest has one app icon shortcut, **Scan a bill** (`/bills/scan`), with its own icons `icons/shortcut-scan-96.png` and `shortcut-scan-192.png` (the camera from the in-app camera button in graphite on the gold of the add button). A long press on the installed app's icon (Android, and Chrome or Edge on a computer) opens the same scan screen as the camera button, which starts the camera at once. iPhones do not show manifest shortcuts. Phones read the shortcuts when the app is installed, so an app installed before 2026-12-11 shows the shortcut only after it is installed again. A real home-screen widget needs the Android shell.
- Bumping `CACHE` in `sw.js` is needed only when `offline.html` changes; the old copy is then deleted.

**Consequences:**

- A deploy shows up on the next page load, exactly as before: the browser's normal HTTP caching is the only caching.
- The app does not work offline beyond the offline screen. Saving data offline would need a different design and is out of scope.
- The Android shell can open the site and gets an offline screen instead of the browser's error page.
