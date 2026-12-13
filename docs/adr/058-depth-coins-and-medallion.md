# ADR-058: Depth for goals and the health score

## Status

Accepted, 12 Dec 2026. The design was shown and approved before it was built.

## Decision

- A goal's progress is a stack of twelve places, each one twelfth of the goal. Filled places are gold coins (rounded down, but any progress shows one coin, and a reached goal shows all twelve); the rest are dashed outlines. The coins settle in one after another when the card appears. `components/CoinStack.tsx`.
- The financial health score is a thick gold medallion that sways slightly; the bright arc is the score out of 100. `components/HealthMedallion.tsx`. The number keeps its screen-reader label.
- The main "New goal" button is raised and presses down when tapped (`.pp-raised`).
- All of it is plain CSS in `src/depth.css`, no 3D library. Movement stops for people who prefer reduced motion. The gold is the same in light and dark themes.
- Charts stay flat: 3D would hurt reading values.

## Later

The raised style can spread to other primary buttons, and milestone coins can fall when a goal is reached.
