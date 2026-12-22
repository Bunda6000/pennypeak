# ADR-063: Left to spend counts bills, goals and everything else

Status: accepted, 22 December 2026. Replaces the Home number and the coach note plan of ADR-016 and ADR-045.

## Context

Home showed "Left to spend" as plan minus spending. The plan was only the bills' expected amounts, the
spending was everything. With $769 of bills and $617.60 of groceries it said $151.40 was left while no
bill was paid, and "$498.60 over the plan" once the rent was paid as planned. The coach note and the
daily notification used the same plan.

Budget.xlsx has income and expense totals per month and no plan row, so it does not define this number.

## Decision

- **Left = income − everyday spending − bills paid − bills to pay − goals.** One calculation,
  `leftToSpend` in the finance engine; `GET /summary/left-to-spend?month=` returns it with its parts.
- **Bills count from the start of the month**, so paying one for its planned amount changes nothing.
  The endpoint catches up on missing bills first.
- **Late bills of earlier months are left out** until they are paid. They have their own list on Home.
- **A goal holds back its monthly plan**, or what really went in this month if that is more. A starting
  amount entered with a new goal is not counted.
- **The coach note** compares everyday spending with income minus bills and goals.
- **Without income, or for an earlier month,** Home shows the month's net.
- Health score details carry numbers (`params`); the app words them in the person's language. The
  English `detail` stays for connected assistants, now in currency units instead of hundredths.
