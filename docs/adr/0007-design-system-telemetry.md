# ADR 0007 — Design system: "timing screen" look, `--st-*` tokens, self-hosted fonts

**Status:** accepted · 2026-12-17

## Context
The product is a 15-minute-grid timesheet. The brief asked for something modern and striking rather than
generic admin UI, with motorsport/telemetry as the mood. The Angular app (WP4) must be able to implement the
design without guessing, and both light and dark must be first class.

## Decision
- **Look:** dark "Asphalt" is the default, light "Paper" the alternative. One accent (Sector Purple), one
  "live" colour (mint) reserved for running/target-reached. Big condensed display numerals, monospace
  tabular times, hairline borders, glow only on live elements.
- **Tokens:** everything lives in `design/tokens.css` as `--st-*` custom properties; themes switch through
  `[data-theme="dark|light"]` on `<html>`. Components never hard-code colours, sizes or durations.
- **Project colours:** the contract stores any `#RRGGBB`. The UI picks text on a project colour with a
  luminance rule (ink vs white, crossover at relative luminance 0.179), so user-defined colours stay readable.
- **Fonts:** free and self-hostable only, from npm (SIL OFL): `@fontsource-variable/big-shoulders-display`,
  `@fontsource-variable/geist`, `@fontsource-variable/geist-mono`. No CDN at runtime.
- **Prototype:** `design/prototype/` is plain HTML/CSS/JS with no build step and is the visual reference,
  not code to ship. Class names (`st-*`) are meant to be ported 1:1.
- **Contrast** is verified numerically (`node design/tools/check-contrast.mjs`, WCAG AA, both themes).

## Consequences
+ WP4 ports tokens verbatim and styles components against them; a re-skin is a token change.
+ No external font/CDN dependency, so the app works offline and under a strict CSP.
− Two extra webfont families to ship (~150 KB woff2 for the latin subsets).
− The prototype and the Angular app can drift; DESIGN.md is the tiebreaker.
