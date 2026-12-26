# ADR-071: The country a person lives in, and receipts from abroad

Status: accepted (26 December 2026)

## Context

PennyPeak is for people in any country. "01/08/2027" is 8 January in the United States and 1 August
nearly everywhere else, "$" and "kr" are the money of several countries, and the scanner took every
total as the person's own currency. Suggestions for new bills only knew Macedonian suppliers.

## Decision

- **Country** (`users.country`, optional). Asked at sign-up and when starting on a device, prefilled
  from the phone's language region; older accounts are asked once on Home. Changed in Settings. It
  affects only bills read from then on. Location is never used.
- **The document decides first.** `dayOrder` looks at the other dates on the bill, then its currency
  (a euro receipt is day first for an American too), and only then the country. When nothing says, the
  two days are kept (`day_options`) and the person picks one; such an email is never applied by itself.
- **Shared signs** mean the money of the trip, the country, or the person's currency, in that order.
- **The scanner converts** at the National Bank's rate for the day of the receipt and shows both
  amounts. `GET /rates?day=` is open, because people with data on the device have no account; it
  receives only a day. Without a rate the person types the amount. A currency picked by hand is
  suggested for later receipts that name none, for 14 days, and is kept on the phone only.
- **Bill type** (electricity, water, phone, ...) read from the sender and words sets the suggested
  category and "every month", in place of a list of Macedonian suppliers.
- **Unreadable mail** sent to the bills address is shown, and the person adds the amount and due date.
- Chrome and Edge have no Macedonian language data, so its month, country and currency names ship
  with the app.

## Consequences

- The rate is the National Bank of North Macedonia's middle rate; a bank's own rate differs a little.
- Currencies outside that list (32) cannot be converted; the amount is typed in the own currency.
- Emails in languages the reader does not know are shown but not read. Reading them with AI is a
  separate step that needs the person's consent.
