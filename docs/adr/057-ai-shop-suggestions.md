# ADR-057: AI suggestions for unknown shops (off until a key is set)

## Status

Accepted, 12 Dec 2026. Built without a provider key; it switches on when the key is added.

## Context

The bank import places shops by saved rules, similar names, the built-in shop list and keywords (ADR-056). Every country has its own shops, so the built-in list will never cover them, and one person cannot keep adding them by hand. An AI model can place most of the leftovers.

## Decision

- The API has a `MerchantClassifier` (`apps/api/src/smart-import/merchant-classifier.ts`). With no key it is a disabled stub; with `ANTHROPIC_API_KEY` set it is the Anthropic implementation.
- `GET /smart-import/ai-status` tells the web app whether the feature exists. While it says `false`, nothing about AI is visible.
- `POST /smart-import/classify` takes shop names only (1 to 300, each up to 80 characters). It sends the model the person's own categories as a numbered list and gets numbers back, so the model never sees or invents ids. Answers outside the lists are dropped.
- The web app asks the person first (a checkbox, remembered on the device), then offers one button for the lines still amber. Answers are shown blue, like other suggestions, with the hint "AI suggested by name". The person still confirms every line.
- Privacy: only shop names and category names leave the API. No amounts, dates, descriptions, account details or user identity.
- Provider failure never blocks the import: the page shows a short note and the lines stay amber.

## Owner setup (never paste the key in chat)

On the `pennypeak-api` Vercel project, add the environment variable `ANTHROPIC_API_KEY`. Optionally `AI_SUGGESTIONS_MODEL` (default `claude-haiku-5-5`). Redeploy the API. The checkbox appears on the next import.

## Later

1. A country setting, so the prompt can say which shops to expect.
2. A shared anonymous cache of shop name, country and category, so each shop is asked about once for everyone.
3. A per-user daily cap if costs need it.
