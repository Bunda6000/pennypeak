# ADR-075: Spending against the usual, with limits

- Status: accepted
- Date: 2026-12-27

## Why

The idea of the app is to see what the money goes on, notice a category going over, spend less on it, and keep the difference. The app said "75,000 left" and showed groups in a chart, but never named the category that was too high.

## Decision

- **Usual** is the average of the last three whole months (looked for in the last six), up to the same day of the month. A month counts when it is a full month (ADR-073) and at most half of its everyday money is not sorted. A spreadsheet month is one total, so it is spread evenly over its days.
- **Above or below usual** needs a difference of at least 15% of the usual and 1% of a month's income, from the 5th of the month on. These numbers are a starting point, not researched.
- A category used in fewer than two of the three months has no usual (tyres, a registration).
- Bills are left out: what paid a bill, and every category that a recurring bill or loan uses.
- **A limit** replaces the usual for its category. The suggested one is halfway from the usual to the lowest of the last five months, in two figures. It is only suggested when it frees at least 1% of income.
- **Heading over** a limit: at least half is used, and the used share is 10 points ahead of where the category usually is by that day.
- One notification per category and month (`warned_month`). None when the limit was already passed when it was set.
- Without a whole month there are only amounts, and the day from which they can be compared. "Everything is as usual" is said only when that is known.

## Screens

- Home: left to spend, then at most three categories that are high, then bills.
- Spending replaces Bills in the bar: Categories, Expenses, Bills. Old `/bills` addresses still work.
- One category: its months, a limit with its sum, its expenses.
- The health score moved to Coach; the trend charts and the year table moved under Spending. Top 5 expenses and the daily quote are gone.

## Compared with Budget.xlsx

The sheet has a row per item and month and no limits. The app keeps that detail and does the comparing.

## Consequences

- It is as good as the sorting. When most of the money is not sorted, the screens say that first. Sorting is still one expense at a time.
- `category_limits` is the table ADR-016 left for later, without months: one limit applies to every month.
