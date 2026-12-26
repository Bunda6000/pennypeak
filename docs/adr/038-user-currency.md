# ADR-038: One currency per user, no conversion

**Status:** Accepted · **Date:** 2026-12-08 · **Supersedes in part:** ADR-008, ADR-028 · **Changed for incoming bills by:** ADR-069

**Context:** PennyPeak began as a copy of Budget.xlsx: amounts in denars with a euro column at a rate of 61.5. The app is meant for people anywhere, who will not know MKD. The product owner asked for a choice of currency in which amounts are shown, and that changing it must **not** change the numbers, only the currency.

**Decision:**

- Each user has one currency (`users.base_currency`), chosen from USD, EUR, JPY, GBP, CNY, AUD, CAD, CHF, HKD, SGD and MKD. New accounts start in USD; existing accounts keep MKD.
- `PUT /me/currency` changes it; `GET /me` and the session answer carry it.
- The web app formats every amount with `formatMoney` (`apps/web/src/money.ts`) using the user's currency. Nothing is converted, so there is no exchange rate, no rate feed and no second "euro" line.
- Labels follow the currency through the `{currency}` placeholder in translations.

**Consequences:**

- Switching from MKD to USD relabels 5,000 as $5,000. This is by design, and Settings says so.
- The MKD/EUR toggle, the euro estimates and the rates screen are gone. The rates API, the `exchange_rates` table and the unused `display_currency` column were removed in the same release as cents (ADR-039).
- Field names said `Mkd`; they are now `Minor` (see ADR-039).
