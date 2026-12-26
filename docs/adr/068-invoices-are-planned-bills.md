# ADR-068: An invoice nobody planned becomes a planned bill

Status: accepted

## Context

The first real bill (EVN) was read without its due date, and the card then asked "Which bill is this
invoice for?". An invoice is an expense that is known but not paid yet, so there is often no bill to
choose.

## Decision

1. An invoice with an amount and no matching bill always becomes a new planned, unpaid bill.
2. If the email does not say when it is due, the card asks only for that date (`dueDate` on confirm).
3. Choosing a bill that is already planned is a link on the card, shown when there are unpaid bills.
4. An invoice does not overwrite another month's bill that has its own invoice number: two unpaid
   invoices from one supplier are two bills. In the same month it updates that month's bill.
5. The invoice's bill is created even when it is due later than next month (`BillsService.createFor`).
6. A trusted sender's invoice without a due date, or due later than next month, still waits for the
   person.
7. EVN is named "EVN". First bills of EVN, Vodovod and Telekom go to Electricity, Water and
   Phone & internet when those categories exist.

## Consequences

- An invoice whose amount cannot be read still has to be typed in or scanned by the person.
