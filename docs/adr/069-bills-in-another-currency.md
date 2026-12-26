# ADR-069: Convert incoming bills in another currency

Status: accepted. Changes ADR-038 for incoming bills only.

## Context

A receipt for $20 was filed as 20 MKD, because the reader dropped the currency.

## Decision

1. The reader keeps the currency next to the amount. A bare "$" is the person's own dollar if they use
   one, else USD; "¥" works the same way. Without a currency the amount counts as the person's own.
2. An amount in another currency is converted once, when the email arrives: receipts at the rate of the
   day they were paid, invoices at the rate of the day they arrived.
3. Rates: official daily middle rates of the National Bank of North Macedonia (free, no key; nothing
   about the person is sent). Other pairs go through the denar.
4. The card shows the original amount, the rate and its day, and the amount can be changed: the
   person's bank uses its own rate.
5. Without a rate the card asks for the amount. It never files the number as it is.
6. A converted amount always waits for the person, even from a trusted sender.
7. Saved data and switching currency in Settings are still never converted (ADR-038).

## Consequences

- A US bill for someone who uses another dollar, written only with "$", is not noticed.
- Emails read before this change are not converted; they have to be sent again.
- Bank import and the bill scanner do not convert.
