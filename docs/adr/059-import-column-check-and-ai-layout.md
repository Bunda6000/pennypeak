# ADR-059: Column check, AI layout help and person transfers on bank import

Status: accepted

## Context

The bank import guessed the columns silently and failed with an error on files it did not
recognise. Statements also carry the other side's account under each payment: private people have
a 13-digit ID number there, and their names were shown, saved as shop rules and could be sent to
the AI shop step (ADR-057).

## Decision

1. After a file is read, a **column check** screen shows which column was read as date, shop,
   money out, money in or one amount column, with a three-line preview. The person confirms or
   changes it. A layout confirmed once is remembered in the browser (keyed by the heading rows) and
   the screen is skipped for the same export.
2. For a **file we cannot read**, and only when the person allowed AI help, the web app sends
   `POST /smart-import/layout` with each column's heading and the share of date-like, money-like
   and text cells. No cell from the data goes out. The API asks the model which column is which,
   keeps only column numbers it was given and refuses an answer with no date, shop or money
   column. Without AI, or when it fails, the person chooses the columns by hand.
3. A line whose second row holds a **13-digit number** is a transfer to a person. Its name is
   dropped at read time: all such lines share the key `person-transfer`, are shown as "Transfer
   to a person", are never sent to the AI and never saved as a named shop rule.

## Consequences

- Other banks work after one confirmation instead of failing.
- Personal names from statements are no longer stored or sent anywhere.
- PDF statements still need a separate reader (later; needs a redacted sample).
- Risk: a shop with a 13-digit number in the second row would be hidden as a person. Seen in no
  sample so far; the line is still imported, only its name is hidden.
