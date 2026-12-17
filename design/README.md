# Stint design system

"An F1 timing screen for your working day." Dark *Asphalt* by default, light *Paper*, one accent (Sector Purple),
one "live" colour (mint), tabular mono numerals everywhere.

- Spec: [DESIGN.md](DESIGN.md) — principles, tokens, components, motion, states, a11y, keyboard map.
- Decision record: [`docs/adr/0007-design-system-telemetry.md`](../docs/adr/0007-design-system-telemetry.md).

## Prototype

Hi-fi clickable prototype (no build step, fake data, state in `localStorage`):

- Hosted (private artifact, owner only): https://claude.ai/artifact/Bo4qF1reWE7a9FmavjgaEu
  — a plain page; Download is hidden there because artifact frames block downloads.
- Locally:

```powershell
cd design
python -m http.server 4173
# open http://127.0.0.1:4173/prototype/index.html
```

Screens: auth, day (drag to paint 15-min blocks, edit popover, keyboard), running-timer dock (synced across tabs
via `BroadcastChannel`), week dashboard, projects, export dialog. Avatar menu has theme and a state simulator
(loading / empty / error / offline). Press `?` for shortcuts.

## Files

| Path | What |
|---|---|
| `tokens.css` | `--st-*` custom properties, `[data-theme="dark" \| "light"]`. This is what WP4 imports. |
| `fonts.css`, `fonts/` | `@font-face` for the three self-hosted OFL fonts (woff2, latin + latin-ext). |
| `prototype/` | `index.html`, `styles.css`, `data.js` (seed + booking rules), `ui.js` (popover/dialog/toast), `day.js`, `week.js`, `projects.js`, `app.js` (router, shortcuts, shell). |
| `prototype/build-artifact.mjs` | Flattens the prototype into one folder for artifact hosting: `node design/prototype/build-artifact.mjs <outDir>`. |
| `tools/check-contrast.mjs` | WCAG AA check of every text/background token pair in both themes (`node design/tools/check-contrast.mjs`, currently 212/212). |

## Fonts (for the Angular app)

Install instead of copying the woff2 files: `@fontsource-variable/big-shoulders-display` (display),
`@fontsource-variable/geist` (UI), `@fontsource-variable/geist-mono` (times, tabular). All SIL OFL.
