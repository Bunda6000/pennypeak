# ADR-061: The app opens offline when the data lives on the device

Status: accepted · Amends ADR-041 for people in device mode

## Context

ADR-060 lets people keep their data on their own phone or computer. The data was local, but the
app itself (page, scripts, the on-device engine) still came from the network, so a person in
device mode could not open PennyPeak without a connection. ADR-041 deliberately keeps the service
worker from storing the app, so that every deploy shows up at once; that reason still holds for
people whose data is in the cloud and who need the network anyway.

## Decision

1. **Opt in by storage mode.** `setStorageMode('device')` (and every page load in device mode)
   sends the service worker `offline-shell:on`; `setStorageMode('cloud')` sends `offline-shell:off`
   and the copy is deleted. Cloud users never get a stored app. Built app only, like the worker.
2. **A file list from the build.** `apps/web/scripts/offline-manifest.mjs` runs after `vite build`
   and writes `dist/offline-manifest.json`: every file in `assets/`, `device/` and `icons/`
   (about 26 MB, 39 files, mostly the database engine). The worker caches exactly that list, four
   files at a time, and then deletes cached files that are no longer in it, so old versions do not
   pile up.
3. **How requests are answered while switched on.**
   - Page loads: network first, and the fresh `index.html` is stored; with no network the stored
     `index.html` is served for any path, so deep links work. Without a stored copy the offline
     screen of ADR-041 is shown as before.
   - Files under `assets/`, `device/` and `icons/`: stored copy first (their names carry a hash,
     so a name never changes meaning). `device/worker.js`, whose name is fixed, is network first.
   - API calls and other sites are never touched. Nothing is stored for a response that is the
     home page standing in for a missing file.
4. **Updates.** An online visit takes the new page and the new file list at once, so deploys
   still show up on the next load. An offline visit runs the last version that was fully stored.
5. **The download is the person's choice.** The copy is about 26 MB, so the page decides when
   the download may start (`apps/web/src/device/offlineDownload.ts`): _only on Wi-Fi_ (default),
   _any connection_ or _only when I tap Download_. The choice is asked on the start screen and can
   be changed in Settings. Where the browser reports mobile data or data saver (Chrome on Android),
   Wi-Fi only waits; where it reports nothing (Safari, Firefox), Wi-Fi only cannot know, so nothing
   starts by itself and the person is asked to tap Download on Wi-Fi.
6. **Progress.** The build writes each file's size into `offline-manifest.json`. The worker counts
   bytes as they arrive and tells the page; a bar and "Downloaded 9 MB of 26 MB" show in a strip
   under the top of the app while it runs, and in Settings. A stopped download keeps the files it
   has and continues from there on the next try. A file the list names but the site does not serve
   makes the download fail (a broken deploy), it is not skipped.
7. The "You are offline, changes cannot be saved" bar is hidden in device mode, where everything
   still works and saves.

## Consequences

- The first visit in device mode downloads about 26 MB in the background, only after the person
  has chosen the device and as their Wi-Fi choice allows.
- A browser may still delete stored files when the device is short of space (Safari most readily,
  unless the app is installed to the home screen). The app asks for persistent storage; if the files
  are gone the app needs a connection once to fetch them again. The data itself is not affected.
- A worker that is switched on intercepts requests for app files; for everyone else the worker
  passes them through unchanged.
- **The bill reader is part of the offline copy** (this replaces the earlier follow-up). The reader's
  worker, engine and language data used to come from a public CDN on first use (ADR-038). The build
  now copies them to `/ocr` on PennyPeak's own site (`scripts/offline-manifest.mjs`: worker from
  `tesseract.js`, engine builds from `tesseract.js-core`, language data from `@tesseract.js-data/*`,
  the same `4.0.0_best_int` files the CDN served), and `readerSources()` points the reader at them
  (with `workerBlobURL: false`, so the worker is a real file the service worker can serve). While
  developing there is no `/ocr`, and the CDN is used as before. This also means cloud users no
  longer send their browsers to a third-party CDN to read a bill.
  - The manifest has two lists. `files` is always downloaded: the app, the reader worker, and
    Macedonian and English data (about 4 MB). `extras` is optional: the engine comes in three
    builds and a browser uses one (about 4 MB), and German and French data are only needed in those
    languages. The page works out which it needs (`readerExtras()`, using the same feature check the
    reader uses) and names them in the `offline-shell:on` message; the worker adds only those.
    Sizes of the chosen extras count in the progress bar and in the size shown before downloading.
  - When the copy is complete and included the reader, the page records `pennypeak.readerLoaded`,
    so the "scanning needs a connection the first time" note on the scan page goes away.
  - A reader file fetched later (for instance another language) is kept as well, while the copy is
    switched on. Switching the app language to German or French while offline and never having
    been online since is the one case that still needs a connection.
  - `scripts/check-offline-build.mjs` runs at the end of `pnpm build` and fails it when
    `offline-manifest.json` is missing, lists a file that is not there or has another size, or
    leaves out the on-device engine, the reader worker, the base languages or every reader engine
    build. Without this a broken build would only show up as a failed download on people's phones.
- Checked in headless Chrome: download the copy, cut the network, open the scan page and read a
  photo of a bill: it reads.
- Checked in headless Chrome: start on the device, stop the server, open `/bills` in a new page:
  the app and its data load. Not yet tried on a real phone in airplane mode.
