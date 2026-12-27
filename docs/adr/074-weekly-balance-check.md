# ADR-074: Weekly balance check instead of logging

Date: 2026-12-27. Status: accepted. Builds on ADR-073.

## Context

Darko will not log expenses. The month-end balance check (NM-31) shows what was not recorded but does not count it.

## Decision

Once a week the person types the balance of the account their income goes to.

- **Sum:** last balance + income due + other money - money moved to goals - balance now = money out. Money out - bills paid = spent.
- **Not sorted yet:** what no expense explains is one `weekly` expense per week (two when it crosses a month, split by days) in the category "Not sorted yet". It is worked out again after every change of expenses, bills or an import, so a later receipt takes its part out and nothing counts twice (last 12 weeks). The rough number of ADR-073 uses the same category. Savings ideas leave it out.
- **On a check's own day** the moment something was entered decides which week it is in.
- **One question at a time,** only when the balance does not fit: more money than expected (other money, a salary that came early, a bill not taken yet, a typing mistake, "I don't know"); as much gone as came in (is the salary there?); money put into goals (does it stay in this account? remembered). Nothing is saved until it is answered.
- **"I don't know"** keeps the new balance and leaves the week unknown. Changing the week's expense by hand is kept as a correction; deleting it makes the week unknown.
- **Known spending:** a checked week counts as spending on each of its days, so four weeks make a full month.
- **When:** Sundays, or 7 days after the last one. Four weeks without a check end it. The month-end check is hidden while it is on.
- **Notification** on Sunday with the daily run (07:00 UTC), can be switched off.

## Consequences

- One account only: a credit card shows up when it is paid off.
- It says how much, not on what. Sorting a week into categories, and limits per category, come next.
- The forecast does not take its starting balance from weekly checks yet.
