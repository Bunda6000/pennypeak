# ADR-070: One entry per company, undo, and bill notifications

Status: accepted. Builds on ADR-065, ADR-068 and ADR-046.

## Decision

1. **One entry per company.** A new bill has a "Comes every month" switch: on for EVN, Vodovod and
   Telekom, off for others, and later as it was last time. On: an ongoing obligation
   (`from_invoices`); each invoice sets its bill, and the amount and day expected next. Off: a
   one-time bill, not listed under Recurring and deleted on the bill itself.
2. The estimate of one month is never taken for another month's invoice.
3. **One review.** "Apply automatically next time" is offered on the first email of a sender.
   Converted amounts, payments that differ from the plan, and invoices without a due date or due
   later than next month always wait for the person.
4. **Undo.** What was applied without asking is listed in the Review inbox for 30 days. Undo puts the
   bill and the entry back and the email up for review. A paid bill is not touched: its payment is
   undone first.
5. **Notifications** (Web Push, on or off per kind for all devices): a forwarded bill arrived; a bill
   is due in 3 days or today; the coach's note. Reminders run with the daily 07:00 UTC job.

## Consequences

- An invoice that never comes leaves an estimate that becomes overdue; the person deletes or pays it.
- The company and amount are readable on a locked phone.
- Emails pasted by hand or read from a connected mailbox send no notification.
