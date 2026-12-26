# ADR-073: PennyPeak only judges what it knows

Date: 2026-12-26. Status: accepted.

## Context

Used as Darko (`tools/darko`), an overspender who had entered only his salary saw "MKD 180,000 left to spend", "under your spending pace", "MKD 2,160,000 put aside in 12 months" and a health score of 76. Missing spending was counted as no spending.

## Decision

The rule is in the finance engine (`spending-known.ts`). Bill payments do not count as everyday spending.

| Shown                                    | When                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Left to spend, exact                     | Everyday spending was added in the first 7 days of the month (or last month, during the first week)                  |
| "About ... left"                         | One rough number was given                                                                                           |
| "After bills and goals", with a question | Neither                                                                                                              |
| Pace and coach note                      | The above, 5 different days this month, and something added in the last 7 days                                       |
| Forecast, what-if, health score          | One finished month with 5 different days, the first 7 and the last 7 covered; or a month from the spreadsheet import |
| "No bills waiting"                       | Nothing is due and the Review inbox is empty                                                                         |

- The rough number is one expense of kind `estimate`, under "Other". What was already added this month is taken off; asking again replaces it; it can be edited and deleted. A bank file that covers the month up to that day removes it.
- After 7 days with nothing new, Home says so and asks for a new number.
- The API returns `forecast: null` and `score: null` with `readyOn`, so connected assistants cannot quote a made-up number either.

## Consequences

- The limits (5 and 7 days) are a starting point, not researched.
- Somebody who really buys on fewer than 5 days a month gets no forecast or score.
- The health score no longer uses the running month.

## In the same release

Country guessed from the phone's clock instead of its language; the new country's currency is offered; the currency section stays open; "Get started" updates at once; clearer choice and a visible "Add money" on goals; a salary needs no name; the add button steps aside while a form is open.
