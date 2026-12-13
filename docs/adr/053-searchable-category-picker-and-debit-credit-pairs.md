# ADR-053: Searchable category picker with "add new category", and debit/credit column pairs

**Status:** accepted

**Context:** The bank import and Scan a bill used a plain select with every category in one long list, and a category that did not exist yet meant leaving the page. Some bank files have no signs at all: they have two unsigned money columns, one for debit (spent) and one for credit (received), sometimes with the same header on both, or a header such as "Износ на должење" that matched the single-amount pattern. The import then read one column only, showed 0 received, and asked "positive numbers are...".

**Decision:**

- `CategorySelect` is now a button that opens a list with a search box (accents and case ignored; Enter picks the first match) and a "+ Add new category" row. That row asks for a name (prefilled from the search text) and a group, creates the category through `POST /categories`, and selects it. A name that already exists in the chosen group is selected instead of duplicated. `useSmartData` exposes `allGroups` and `addCategory` for this.
- Column detection: a header that names debit or credit is never taken as the single amount column. When only one amount column is found, or none by header, the cells are checked for a twin: two money columns where each line fills one or the other (zeros count as empty; a running balance, which fills every line, does not qualify). The column filled on more lines is the debit, because most lines on a personal account are spending.

**Consequences:** The guess for which column is spending can be wrong on an account that is mostly income; the totals shown before importing ("spent / received") make that visible. Banks that put debit and credit in different orders still work when their headers say which is which.
