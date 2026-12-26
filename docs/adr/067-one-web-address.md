# ADR-067: One web address, pennypeak.mijakforge.com

Status: accepted

## Decision

- The app, its API (`/api/v1`), links in emails, the Claude and ChatGPT connection and the store
  listing all use `https://pennypeak.mijakforge.com`.
- `pennypeak.vercel.app` sends people to the same page there. A browser keeps data per address, so
  someone with data on their device (ADR-060) stays on the old address.
- Bills are received at `bills.pennypeak.mijakforge.com`. The app's own name is a CNAME to Vercel and
  cannot have mail records.
- `pennypeak-app-api.vercel.app` stays as the place the web app forwards API calls to. Nobody needs to
  type or see it.

## Consequences

- People coming from the old address log in once more, and choose their theme and language again.
- The old address cannot be turned off while someone keeps data on a device there.
