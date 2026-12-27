# ADR-076: The coach names the category, and a week is sorted in one question

- Status: accepted
- Date: 2026-12-27
- Builds on ADR-073, ADR-074 and ADR-075

## Why

Home named a category that was too high while the coach said "54,000 under your spending pace". And sorting "Not sorted yet" meant editing expenses one by one, which nobody busy will do.

## Sorting a week

- After the balance there is one question: "Where did it go?". It starts with the shares of the last sorted week, in round amounts, so an ordinary week is one more tap.
- The first time the person taps up to three categories. The amount is split evenly over them and one part that stays not sorted.
- After four weeks in a row kept as suggested, it is asked once without amounts. Four is a starting point, not researched.
- "Sort it" in Spending opens the same question for each unsorted week of the last four.
- `weekly_splits` keeps what the person said, and what was already known of that category then. The `weekly` expenses are made from it. A later receipt first reduces its own category, then what is not sorted, and only then the other categories.
- Amounts with a sorted part are shown as "About".
- Changing or deleting such an expense in the list changes the split. A deleted sorted part goes back to "Not sorted yet", because the money did leave the account.

## The coach

1. The category furthest above its usual, or heading over its limit, with one button. One that is already past its limit comes last: nothing more can be done about it this month.
2. Nothing too high, and what is left covers the rest of a usual month: "Everything is as usual", with the difference offered to a goal.
3. Categories cannot be compared: the pace of all spending, as before.

- An idea about the category in the card is not shown below it with other numbers.
- Home shows the coach line only when it adds something to "Above your usual".
- Notifications follow the same order. A category is named at most once a month, by the coach or by its limit (`category_notices`, `category_limits.warned_month`), also after a new limit.

## Consequences

- Sorted weeks are estimates, and "usual" is built on them too. A person who always taps "Looks right" teaches the app little; the empty question every fifth week is there for that.
- The health score does not know any of this yet: it still counts unspent money as saved.
