# ADR-064: Fewer choices per screen, and one set of motion rules

Status: accepted, 22 December 2026. Design approved as a prototype. Replaces ADR-043 (styles) and the
bottom-bar customising, and changes parts of ADR-035, 042, 045 and 058.

## Decision

**Fewer choices (Hick's law)**

- Bills has three tabs: To pay (late first), Spent (paid bills included), Recurring. Old `?tab=` links still work.
- One add button on every screen: type, scan or import. Recurring has one add button of its own.
- Forecast is part of Coach; `/forecast` leads to `/coach#forecast`. Settings is a list of subjects.
- Removed: the free-text question box (it understood English keywords only; it returns with a real AI
  model behind `COACH_PROVIDER`), four extra styles (a saved one becomes the light or dark it was built on),
  the floating daily quote (now a line on Home), bottom-bar customising.
- `PUT /me/nav-bar` and `users.nav_bar` stay for backups made earlier; the app no longer uses them.

**Within reach (Fitts's law)**

- The add button sits in the middle of the bottom bar, over nothing. Tap targets are at least 48 px.
- A bill is paid with one tap for today and what it costs now. Undo stays for 6 seconds. A tap on the row
  opens another day, another amount or the invoice.

**An answer at once (Doherty threshold)**

- `api/lastAnswer.ts` keeps the last answer per question in memory; a screen shows it while it asks again.
  It is cleared on log out.
- Changing month or horizon keeps the old numbers, faded, until the new ones arrive.
- A payment shows as paid before the server answers, and goes back with the reason if it is refused.
- The savings slider is worked out on the phone. Screens used now and then load when first opened.

**Motion**, all in `motion.css` and `src/motion`, all off when the phone asks for less motion:

| Rule                       | Piece                  | Where                                              |
| -------------------------- | ---------------------- | -------------------------------------------------- |
| Pulse to confirm           | `pp-pulse`             | paying a bill, saving an expense, adding to a goal |
| Expand the same element    | `Expand`, `pp-add`     | bills, goals, ideas, settings, add button          |
| Cross-fade icons with blur | `Swap`                 | pay to check, menu to close                        |
| Rubber band past the edge  | `rubberBand`           | month card, swiped rows, add panel                 |
| Reveal with masks          | `pp-wipe-*`, `pp-menu` | months, tabs, charts, menu                         |
| Stage the focus            | `pp-stage`, `pp-veil`  | open rows, add panel, menu                         |

## Also changed

- The coach said putting the leftover into a goal once brought it as much closer as paying it every
  month. It now counts the amount once.
- An expense that paid a bill carries `billId`, so it offers Undo payment instead of a delete that fails.
- The balance check shows from two days before the end of the month.
