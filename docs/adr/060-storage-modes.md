# ADR-060: Choose where your data lives: PennyPeak cloud or this device

Status: accepted

## Context

Some people do not want their finances on a server, and some do not want an account. Everyone
should still be able to change their mind later. The app had one storage place: the PennyPeak
cloud, behind an account (ADR-006).

## Decision

1. **Two storage modes.** A new person picks one on `/start` (the welcome button): _on this
   device_ (no account, no password) or _in the PennyPeak cloud_ (the existing register flow).
   The choice is kept in `localStorage` (`pennypeak.storage` = `device`; absent means cloud).
   Settings shows the current mode and moves data in either direction.
2. **The same server code runs on the device.** The real NestJS services, controllers and Prisma
   repositories run inside a Web Worker against PGlite (Postgres compiled to WASM, stored in
   IndexedDB as `idb://pennypeak`). The server's own SQL migrations are applied to it, minus the
   row-level-security lines, and tracked in `_device_migrations`. This keeps one set of business
   rules (money maths, bills, loans, goals, forecast, coach) instead of a second copy for the
   phone.
3. **In-process routing.** `apps/api/src/device/dispatcher.ts` reads the controllers' Nest
   decorators and calls them directly: no HTTP, no guards (there is one fixed device user), but
   the pipes (Zod, UUID) and the `ApiErrorBody` error shape stay. The web `request()` helper
   sends calls to the worker in device mode and to `fetch` otherwise; `cloudApi()` always goes to
   the server and is used for moves.
4. **Device build.** `pnpm --filter @pennypeak/api build:device` bundles the engine with Vite into
   `apps/web/public/device` (gitignored, built by `pnpm build` of the web app). Prisma has a second
   generator, `localClient` (workerd runtime), and build-time aliases swap the Prisma service, the
   AI classifier (not available on the device) and `@nestjs/platform-express`. Node built-ins Nest
   touches are shimmed.
5. **Backup and moves.** `GET /backup` exports every table of the account as one JSON file
   (`pennypeak-backup` v1, big numbers and dates tagged); `POST /backup` imports it, only into an
   **empty** account (409 otherwise). Restore gives every row a fresh id and rewrites the references between rows, because ids are unique across all accounts and a file from an account that still exists would otherwise collide. Rows are always saved under the caller, whatever `userId` the file claims, and a reference to another account's row fails the database's composite key check. It exists on the server and on the device. _Cloud to device_
   exports, imports on the device (optionally replacing what is there), then can delete the cloud
   account last. _Device to cloud_ exports, registers or logs in, imports, then can erase the
   device copy. A backup file can also be downloaded and restored from `/start`.
6. **No account on the device.** A fixed device user owns the data. Anyone who can open the
   phone or browser can open the app; Settings says so.

## Consequences

- Features that need our server are off on the device: AI help (bill text, shop names, import
  layout), the bill email inbox, push notifications, feedback, password reset, scheduled jobs.
  The UI hides them in device mode.
- **Data loss is the user's risk on the device.** Clearing browser data or losing the phone loses
  everything; we cannot recover it. The start screen, Settings and the privacy policy say so, and
  the app asks the browser for persistent storage. Backups are manual.
- **Not fully offline yet.** The service worker deliberately caches only `offline.html`
  (ADR-041), so the app shell and the engine still load over the network. The data is local, but
  opening the app with no connection needs a shell cache first. Follow-up.
- First start on a device takes about 6 s (database set-up), later starts about 1 s. The engine
  adds about 20 MB of static files (PGlite, query compiler) that load only in device mode.
- Backups travel as one JSON request: the API body limit is 4 MB, below Vercel's 4.5 MB cap.
  A very large history may not move to the cloud until the import is chunked.
- Privacy policy and the Play data-safety notes now describe both modes.
- Open: the budget-spreadsheet import (exceljs) is untested on the device build; restoring a
  backup from a newer app version is rejected rather than migrated.
