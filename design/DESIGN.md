# Stint — Design System

> Narrative: **the F1 timing screen for your working day.** 96 fifteen-minute sectors, one live lap timer,
> a weekly target to chase. Dark, high-contrast, instrument-like — with one signature colour (Sector Purple)
> and one signal colour (Sector Green = live / on target).

Files: [`tokens.css`](./tokens.css) (source of truth for values) · [`fonts.css`](./fonts.css) (prototype-only @font-face) ·
[`prototype/`](./prototype/index.html) (clickable hi-fi reference) · [`tools/check-contrast.mjs`](./tools/check-contrast.mjs) (AA gate).
If this document and `tokens.css` disagree, `tokens.css` wins — fix the doc.

Inspiration only (landonorris.com, mclaren.com): full-bleed dark canvas, oversized condensed uppercase display type,
tiny tracked labels, one electric accent, grain/contour texture, restraint. No brand colours, names, logos or layouts are reused
(no lime, no papaya orange — Stint is violet + mint).

---

## 1. Principles & voice

1. **Time is the hero.** Numerals are the loudest thing on every screen (display face, tabular, huge). Chrome is quiet.
2. **Instrument, not toy.** Precise 2–14 px radii, hairlines, mono labels, grid geometry visible. No bubbly shapes, no emoji, no illustrations beyond line icons.
3. **The grid is the product.** The 15-minute block is the atom: it recurs in the day grid, the week bars (stepped), the logo, empty states and loaders.
4. **One accent, used for intent.** Purple = "this is what you can act on / is selected". Green = "live or reached". Everything else is neutral or a project colour.
5. **Fast feels good.** Motion confirms an action (a block *lands* on the grid, a ring *fills*); it never decorates or delays. Everything is interruptible and has a reduced-motion fallback.
6. **Accessible by construction.** AA everywhere (checked by script), never colour alone (patterns/labels), full keyboard path for painting time.

**Voice:** short, calm, a little dry; second person; sentence case; numbers over adjectives. Uppercase is reserved for display headings and mono labels.

| Do | Don't |
|---|---|
| "No entries today. Drag on the grid to log time." | "Oops! Looks like you haven't tracked anything yet 😢" |
| "Booked 1 h 15 min to Atlas." | "Success! Your time entry has been saved successfully." |
| "Can't reach the server. Retrying in 4 s." | "Something went wrong." |
| "32 h 15 of 40 h · 7 h 45 to go" | "You're doing great!" |

Duration formats: `1 h 15` (UI prose, `h` and a numeric, no leading zero on hours), `01:15` (clocks, timer, grid labels, mono), `1.25` only in CSV/JSON exports.

---

## 2. Colour

All colour values are CSS variables in `tokens.css`. Components reference **semantic** tokens only (`--st-bg-1`, `--st-text-2`, `--st-accent`), never raw hex.
Theme switch: `document.documentElement.dataset.theme = 'dark' | 'light'`. "Auto" is resolved in JS from `prefers-color-scheme` and stored (`localStorage['stint.theme']` = `auto|dark|light`). Default and first paint: dark.

### 2.1 Surfaces & lines

| Token | Dark "Asphalt" | Light "Paper" | Use |
|---|---|---|---|
| `--st-bg-0` | `#0A0B0F` | `#F2F0EA` | app canvas |
| `--st-bg-1` | `#11131A` | `#FFFFFF` | cards, panels, nav rail |
| `--st-bg-2` | `#171A23` | `#F8F7F3` | inputs, hover, nested |
| `--st-bg-3` | `#1F2330` | `#EBE8DF` | pressed, selected row, popovers |
| `--st-line-1/2/3` | 7 / 14 / 26 % ink | 7 / 14 / 28 % ink | hairline / divider / emphasised divider |
| `--st-border-control` | `#7B829B` | `#7D8294` | outline of inputs/buttons (≥ 3:1, WCAG 1.4.11) |

Depth = lightness step + hairline border. Dark theme has a faint film-grain overlay (`--st-grain`, 5 %) on `body::before` and an optional blueprint grid (`--st-grid-line`) on hero panels.

### 2.2 Text

| Token | Dark | Light | Use | Min ratio (any surface) |
|---|---|---|---|---|
| `--st-text-1` | `#F3F1EA` | `#0D0F14` | primary | ≥ 14 |
| `--st-text-2` | `#B6BBC8` | `#424856` | secondary | ≥ 7 |
| `--st-text-3` | `#8F96AB` | `#5A6072` | labels, placeholder, helper | ≥ 4.5 |
| `--st-text-disabled` | `#5C6277` | `#9A9EAC` | disabled only (exempt from AA by WCAG; never convey info) | – |

### 2.3 Accent, live, status

| Role | Dark | Light | Notes |
|---|---|---|---|
| `--st-accent` (fill) | `#7655FF` | `#5B3BF0` | primary button, selection, focus; **white text on it ≥ 4.5** |
| `--st-accent-text` | `#AC9FFF` | `#4F2FE6` | accent used as text/icon on surfaces |
| `--st-accent-soft` / `-line` | 16 % / 55 % | 10 % / 50 % | tinted backgrounds, outlines |
| `--st-live` | `#2BF0A8` | `#00A46D` | running timer, connected, target reached. Fill takes `--st-on-live` ink |
| `--st-live-text` | `#2BF0A8` | `#006B46` | live colour as text |
| `--st-warn` / `-text` | `#FFC53D` | `#F2A900` / `#805300` | approaching limit, conflict, offline-queued |
| `--st-danger` / `-text` | `#FF4D5E` / `#FF7A87` | `#E0243B` / `#B81C31` | destructive, error. Now-line also uses red (`--st-now`) |
| `--st-focus` | `#C9BFFF` | `#4326C8` | focus ring (two-tone, see §9) |

### 2.4 Project colours (data-viz) — 12 hues

Generated in OKLCH (dark: L 0.75 / C 0.17 equal-lightness hue steps; light: darkened until ≥ 4.6:1 on `#F2F0EA`). Hue order is shuffled so neighbours in a legend are easy to tell apart. Assigned in this order to new projects (user may override with any `#RRGGBB`, the contract stores a hex string).

| # | Name | Dark | Light |
|---|---|---|---|
| 1 | Cyan | `#00CAE1` | `#00768C` |
| 2 | Tangerine | `#FE8C2C` | `#B54A00` |
| 3 | Orchid | `#C78FFF` | `#8951BF` |
| 4 | Pitch | `#53CA6D` | `#007D20` |
| 5 | Rose | `#FF7AA5` | `#BC3A6A` |
| 6 | Cobalt | `#7BA8FF` | `#3E64CE` |
| 7 | Amber | `#DAA500` | `#946100` |
| 8 | Mint | `#00CFA1` | `#007B54` |
| 9 | Flare | `#FF7D76` | `#C13C3B` |
| 10 | Magenta | `#F17FD3` | `#AD4193` |
| 11 | Citron | `#A5BB16` | `#627300` |
| 12 | Sky | `#00BAFF` | `#006EBA` |

Rules
- Each colour is ≥ 4.5:1 as **text/graphic** on `bg-1` and `bg-2` in its theme (3:1 on `bg-3`), and takes `--st-on-proj` (ink on dark, white on light) at ≥ 4.5:1 as a **fill**. Checked by `check-contrast.mjs`.
- **Arbitrary user hex** (contract allows any `#RRGGBB`): fill = the hex, text on it = ink or white, whichever has the higher contrast (WCAG luminance); *never* render the hex itself as text colour — use `--st-text-1` with a colour dot. Painted blocks always carry the project name label so colour is never the only cue; in the legend/week bars colour is paired with name and value.
- Colour-blind safety: adjacent stacked segments are separated by a 2 px `bg-1` gap; the day grid shows the label inside the block; for ≥ 9 simultaneous projects the bar legend adds a letter/number badge (index) next to the dot.

---

## 3. Typography

| Role | Family (npm package) | Weight | Notes |
|---|---|---|---|
| Display | **Big Shoulders Display** (`@fontsource-variable/big-shoulders-display`) | 800 (700 for small) | uppercase, `letter-spacing: -0.005em`, line-height 0.84 for ≥ 56 px. Page titles, hero numerals, timer. |
| UI | **Geist** (`@fontsource-variable/geist`) | 400/500/600 | body, buttons, inputs |
| Data | **Geist Mono** (`@fontsource-variable/geist-mono`) | 400/500 | clock times, durations, labels. Always `font-variant-numeric: tabular-nums slashed-zero` (`--st-numeric`). |

All three are SIL OFL, self-hostable via npm. Angular: add `@fontsource-variable/*/index.css` to `styles` in `angular.json` (or `@import` in `styles.scss`). Fallback stacks are in tokens.

| Token | Size | Line | Style | Where |
|---|---|---|---|---|
| `--st-text-5xl` | 80→168 px fluid | 0.84 | display 800 | hero numeral (week total, running timer on desktop) |
| `--st-text-4xl` | 56→96 | 0.84 | display 800 | big stat, target % |
| `--st-text-3xl` | 40→56 | 0.9 | display 800 uppercase | page title ("DAY", "WEEK") |
| `--st-text-2xl` | 32 | 1.1 | display 700 uppercase | section / dialog title |
| `--st-text-xl` | 24 | 1.2 | sans 600 | card title |
| `--st-text-lg` | 20 | 1.3 | sans 600 | sub-title |
| `--st-text-md` | 17 | 1.5 | sans 400 | lead, inputs on touch |
| `--st-text-base` | 15 | 1.5 | sans 400 | body |
| `--st-text-sm` | 13 | 1.4 | sans 500 / mono 400 | dense UI, table, chips |
| `--st-text-xs` | 12 | 1.4 | sans 400 | helper, caption |
| `--st-text-2xs` | 11 | 1.2 | **mono 500, uppercase, +0.14em** | eyebrow labels, axis ticks |

Rules: never below 11 px; time values always mono + tabular; no italics; display face only uppercase; max line length 68 ch for prose.

---

## 4. Spacing, radius, elevation

- **Spacing:** 4 px base: `--st-space-1…24` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96. Card padding 16 (mobile) / 24 (≥ 768). Stack gap in forms 16. Section gap 32/48.
- **Radius:** `xs 2` (grid blocks, tick marks) · `sm 4` (chips) · `md 8` (buttons, inputs) · `lg 14` (cards) · `xl 22` (dialog, timer dock) · `pill`. Concentric rule: child radius = parent radius − padding (min 2).
- **Elevation:** dark: lighter surface + 1 px inner top highlight + soft black shadow (`--st-shadow-1/2/3`); light: coloured-neutral shadows. 1 = card hover/popover, 2 = dock/menu, 3 = dialog. Accent glow (`--st-accent-glow`) only on the primary CTA in `:hover`/`:focus-visible` and on the active drag selection.
- **Texture:** grain overlay (`opacity: --st-grain-opacity`, `mix-blend-mode: overlay`, `pointer-events:none`), hidden when `prefers-reduced-transparency` or `print`. Hero panels may show the telemetry grid (`--st-grid-line`, 24 px) masked with a radial fade.

---

## 5. Layout, grid & breakpoints

| Name | Min width | Layout |
|---|---|---|
| base | 0 (design target 390) | single column, bottom tab bar (64 px), timer dock above tab bar, margins 16 |
| `sm` | 480 | wider cards, 2-col stat tiles |
| `md` | 768 | margins 24, 2-col content (grid + side panel stacks below grid ≤ 1023) |
| `lg` | 1024 | **left rail 72 px** (icons) replaces tab bar; day view = grid + 320 px side panel; timer dock moves to bottom of the content, floating |
| `xl` | 1280 | rail expands to 232 px (icons + labels), margins 40 |
| `2xl` | 1536 | content max-width 1440 centred |

Page frame: `[rail] [main (max 1440, margins)]`, topbar 56 px sticky (page title left; sync chip, theme toggle, export, avatar right). 12-column grid, 24 px gutter at ≥ 1024 (16 below). Touch targets ≥ 44 px (`--st-touch-min`); on `(pointer: coarse)` the day-grid slot grows 24 → 28 px.

Safe areas: `padding-bottom: env(safe-area-inset-bottom)` on tab bar and dock; `viewport-fit=cover` only with that padding.

---

## 6. Motion

Principles: *confirm, don't decorate*; ≤ 360 ms for anything the user waits on; use transform/opacity only; interruptible.

| Token | Value | Use |
|---|---|---|
| `--st-dur-instant` | 90 ms | press, checkbox/toggle |
| `--st-dur-fast` | 140 ms | hover, focus, tab underline |
| `--st-dur-base` | 220 ms | chips, menus, popover, toast in |
| `--st-dur-slow` | 360 ms | dialog, route change, bar growth |
| `--st-dur-slower` | 600 ms | ring fill, numeral count-up (once per load) |
| `--st-dur-ambient` | 2400 ms | live pulse loop |
| `--st-ease-out` | `cubic-bezier(.16,1,.3,1)` | entering, default |
| `--st-ease-in-out` | `cubic-bezier(.65,0,.35,1)` | moving between states |
| `--st-ease-snap` | `cubic-bezier(.34,1.4,.64,1)` | block lands on grid (scale 0.96→1) |

Signature moments
1. **Block lands.** On pointer-up the painted selection snaps into an entry: 140 ms scale 0.96→1 + a 1-frame brightness flash; the duration label counts up while dragging.
2. **Live pulse.** Running timer: mint dot + ring pulse (`--st-dur-ambient`), the digit that changes ticks with a 90 ms vertical slide (seconds only).
3. **Ring fill.** Target ring sweeps from 0 to value in `--st-dur-slower`, numeral counts up in sync; plays once per route entry.
4. **Stepped bars.** Week bars grow from the baseline in 15-min *steps* (`steps(n)` timing on height), echoing the grid; stagger 40 ms per day.
5. **Route/hero reveal.** Page title slides up 12 px + fades (360 ms, ease-out); content staggers by 40 ms (max 6 items).

**Reduced motion** (`@media (prefers-reduced-motion: reduce)`): tokens collapse every `--st-dur-*` to 1 ms (state still changes, nothing travels); ambient pulse becomes a static dot; no count-up (final value rendered); no parallax/stagger; drag still works (it is direct manipulation). Never rely on motion alone to show state.

---

## 7. Iconography

- Line icons, 24 × 24 viewBox, **1.75 px stroke**, round caps/joins, `currentColor`; rendered at 20 px in UI (16 px in chips/dense). Own set drawn in the prototype (inline SVG sprite): day, week, folder (projects), download/export, play, stop, plus, trash, pencil, check, x, chevron-l/r, sun, moon, wifi/offline, logout, clock, eraser, brush.
- Recommended implementation in Angular: inline SVG sprite component (`<st-icon name="day">`) — no icon-font, no runtime fetch. Any open-source line set with the same stroke (Lucide) is an acceptable stand-in; keep stroke 1.75.
- Icon-only controls always have `aria-label` + visible tooltip on hover/focus (`title` is not enough on touch — show label in the tab bar).
- Logo mark: three stepped bars (the 15-min blocks) rising left → right in accent; wordmark **STINT** in display 800.

---

## 8. Components

State vocabulary for all interactive components: **default · hover · focus-visible · active/pressed · disabled · loading · error** (+ selected where relevant). Every one of them uses a ≥ 3:1 boundary or fill change; focus ring per §9.

### 8.1 Button
| Variant | Default | Hover | Active | Disabled |
|---|---|---|---|---|
| **Primary** | `--st-accent` fill, `--st-on-accent`, 600 | `--st-accent-hover` + `--st-accent-glow` | `--st-accent-press`, translateY(1px) | `--st-bg-3` fill, `--st-text-disabled`, no shadow |
| **Secondary** | transparent, 1 px `--st-border-control`, `--st-text-1` | `--st-bg-2` fill | `--st-bg-3` | border `--st-line-2`, disabled text |
| **Ghost** | no border, `--st-text-2` | `--st-bg-2`, `--st-text-1` | `--st-bg-3` | disabled text |
| **Danger** | `--st-danger` fill, `--st-on-danger` | 90 % brightness | – | as primary |
| **Live (start/stop timer)** | `--st-live` fill, `--st-on-live`; Stop = outlined danger | glow in live colour | – | – |

Sizes: `md` 40 px (min-width 88), `lg` 48, `sm` 32 (desktop dense only); touch ≥ 44 hit area. Radius 8. Padding 0 16. Icon + label gap 8. **Loading:** label replaced by 3-dot stepped loader, width locked, `aria-busy="true"`.

### 8.2 Input / textarea
Height 44 (touch) / 40. Fill `--st-bg-2`, 1 px `--st-border-control`, radius 8, text `--st-text-1` 15 px, placeholder `--st-text-3`. Label above (mono 11 uppercase tracked, `--st-text-3`), helper below (12 px). **Hover:** border `--st-text-3`. **Focus:** border `--st-accent`, ring §9. **Error:** border `--st-danger`, helper in `--st-danger-text` with icon, `aria-invalid="true"` + `aria-describedby`. **Disabled:** `--st-bg-1`, dashed border. Numeric/time inputs use mono + tabular. Note field shows `n/500` counter in mono.

### 8.3 Select / combobox (project picker)
Trigger = input style + chevron; list = popover (bg-3, shadow-2, radius 8, max-height 320) of options with colour dot (8 px) + name + client (text-3). Typeahead, ↑↓ Enter Esc, `role="listbox"`/`option`, `aria-activedescendant`. Selected option has a check and `--st-accent-soft` fill. Archived projects are hidden unless "Show archived" is toggled.

### 8.4 Chip
Height 28 (32 touch), radius pill, 13 px/500, padding 0 12. Variants: **filter/toggle** (outline → selected: `--st-accent-soft` fill + `--st-accent-line` border + `--st-accent-text`), **project chip** (colour dot + name; selected = fill with project colour + `--st-on-proj` text), **status** (live: mint soft bg + pulsing dot; warn; danger; neutral). Removable chips show a 16 px × and are keyboard-removable (Backspace/Delete).

### 8.5 Card
`--st-bg-1`, 1 px `--st-line-2`, radius 14, padding 16/24, optional header row (eyebrow label left, action right). Interactive card: hover border `--st-line-3` + shadow-1, focus ring; selected: `--st-accent-line` border. "Hero card" variant: telemetry grid background + accent corner tick marks (4 × 12 px L-brackets in `--st-line-3`).

### 8.6 Tabs / segmented control
Tabs (page level, e.g. Day / Week / Month): text 13 px mono-upper tracked, underline 2 px `--st-accent` that slides (140 ms) between tabs; inactive `--st-text-3`, hover `--st-text-1`. `role="tablist"`, ←/→ move & activate, Home/End. Segmented control (theme toggle, export format): pill group on `--st-bg-2` with a sliding `--st-bg-3` thumb; same keyboard.
Mobile bottom tab bar: 4 destinations (Day, Week, Projects, Account/Export), 64 px, icon 22 + 11 px label, active = accent icon + 2 px top bar.

### 8.7 Dialog
Centered modal (≥ 768: width 480–560, radius 22, shadow-3; < 768: **bottom sheet** full width, radius 22 22 0 0, drag handle, max-height 90 vh). Scrim `--st-scrim` + 8 px backdrop blur. Title display 700 24 px uppercase, close button top-right. Footer: secondary left, primary right (stacked full-width on mobile). Enter: scale 0.97→1 + fade, sheet: translateY(24→0), 360 ms ease-out; Exit 140 ms ease-in. Focus trap, `role="dialog" aria-modal="true" aria-labelledby`, Esc closes (unless destructive pending), focus returns to trigger, background `inert`.

### 8.8 Toast
Bottom-left on desktop (above dock), full-width above tab bar on mobile. bg-3, 1 px line-2, radius 8, 14 px text, optional action (accent-text button) e.g. **Undo**; 5 s auto-dismiss (pauses on hover/focus), max 3 stacked. Left 3 px bar colour = intent (live/info/warn/danger). `role="status"` (`role="alert"` for errors, persistent until dismissed). Enter slide-up 220 ms.

### 8.9 Timer dock
Persistent across routes: desktop floating bar bottom-centre of content (max 880 wide, height 72, radius 22, bg-2 + shadow-2, 1 px `--st-live-line` when running); mobile pinned above the tab bar, full-width, 64 px.
- **Idle:** project select · note input (placeholder "What are you working on?") · big **Start** (live button, ▶).
- **Running:** pulsing mint dot · project chip + note (editable inline) · elapsed `HH:MM:SS` in display face 40 px mono-tabular (seconds in `--st-text-2`) · "→ books 09:00–10:15 (1 h 15)" preview in mono 12 px (applies the 15-min rounding rule) · **Stop** (danger outline).
- **Stopping:** button loading; **Stopped:** toast "Booked 1 h 15 to Atlas" with Undo; new block lands on the grid (signature moment 1).
- **Other tab running:** dock shows "Running in another tab" chip only if the sync channel is degraded; normally it simply mirrors state.
- **Offline / reconnecting:** dock stays functional (local ticking), warn chip "Offline — will sync". **Error:** inline `--st-danger-text` message under the dock with Retry.
`aria-live="off"` for ticking digits; a visually hidden `aria-live="polite"` region announces start/stop and every 15 min of elapsed time.

### 8.10 Day grid (the signature component)
Vertical timeline, 00:00 → 24:00, **96 slots × 24 px** (28 px on coarse pointers) = 2304 px, scrolls inside the page; initial scroll puts "now" (or 07:00 on past days) at 1/3 height.

| Part | Spec |
|---|---|
| Hour labels | left column 56 px, mono 11 px `--st-text-3`, `HH:00`, aligned to hour line; the current hour label turns `--st-text-1` |
| Lines | 15-min hairline `--st-line-1`; hour line `--st-line-2`; half-hour dashed-less, same as 15 |
| Off-hours | 00–06 and 22–24 get `--st-slot-off-hours` overlay (still paintable) |
| Empty slot | transparent; **hover**: `--st-bg-2` fill + 2 px left tick in `--st-text-3`; ghost label of the slot time in mono at the right edge |
| **Painted entry** | project colour fill at 100 % (dark: solid; light: solid), radius 2 (outer corners 6), 2 px `bg-1` inset gap between consecutive entries, label = project name (13/600, `--st-on-proj`) + `HH:MM–HH:MM · 1 h 15` (mono 11) + note line if height ≥ 3 slots. Min height 1 slot shows name only. Timer-sourced entries carry a small ◷ glyph. Left 3 px edge in `rgb(0 0 0 / .25)` for definition |
| Entry hover | brighten 6 %, resize handles (top/bottom 8 px bars, `ns-resize`) appear, cursor `grab` |
| Entry selected | 2 px `--st-focus` outline + `--st-accent-glow`; popover (project, note, delete) anchored right/top |
| **Drag (paint)** | pointer-down on empty slot starts a selection; moving extends over contiguous free slots (stops at the next entry); live overlay: `--st-selection` fill + 2 px dashed `--st-accent` outline + floating duration badge (display 24 px, "1:15") that follows the pointer; the active project colour tints the overlay (35 %). Pointer-up commits. Esc cancels. Slots are snapped; sub-slot movement never changes the result |
| **Now line** | 2 px `--st-now` line across the full width + 10 px glowing dot on the hour column + mono `HH:MM` pill; only on today; moves each minute (transform, 220 ms) |
| Future | slots after now are normal and paintable (planned time is allowed) |
| Conflict | overlapping is impossible by construction; a drag that would overlap clamps and shows `--st-warn` outline flash 140 ms + hint "Slot taken" |
| Loading | skeleton: 96 hairline rows + 3 shimmering blocks (shimmer off in reduced motion → static 8 % tint) |
| Error | inline banner above the grid (danger-soft bg): "Couldn't load entries. Retry" — grid stays rendered dimmed 40 % |
| Empty day | centered helper over the working hours: stepped-blocks glyph + "No entries today. Pick a project, then drag on the grid." |

**Brush model:** an *active project chip* row above the grid (1–9 keys select); drag paints with that project. Alt-drag or the eraser chip deletes slots. Popover edits retroactively.
**Day summary side panel (≥ 1024; below the grid on smaller):** total (display 4xl), vs daily target (weekly/5) mini ring, by-project list, first/last entry, gaps count.
**Day navigation:** ‹ › buttons, "Today" button, date label in display type, week strip (7 days, today ringed, days with entries have a mint tick).

### 8.11 Week bars
7 vertical stacked bars (Mon–Sun), segments by project colour with 2 px `bg-1` gaps, top-rounded 2 px; value label above (mono 12), day label below (mono 11 uppercase). Dashed horizontal **daily target line** (weekly target / 5 working days) with right-aligned label. Today's column has a `--st-accent-soft` backdrop and accent label; future days at 25 % opacity outline-only. Hover/focus on a bar shows a tooltip (bg-3) with the by-project list. Bars are focusable buttons (`aria-label="Tuesday, 7 h 45, Atlas 4 h, Orion 3 h 45"`); Enter navigates to that day. Mobile: same chart, labels shrink to 1 letter, tooltip becomes tap-to-select with details panel beneath. Chart has a visually hidden data table fallback.

### 8.12 Target ring
Circular progress, 240 px (desktop) / 200 px (mobile): track `--st-line-2` 14 px stroke, value stroke `--st-accent` (→ `--st-live` once ≥ 100 %), **butt** caps with 15-min tick marks (160 ticks = weekly target slots rendering optional as 40 major ticks per hour of target). Centre: logged hours in display 800 (≥ 80 px) with `h` unit, under it "of 40 h" mono + "7 h 45 to go" / "Target reached +1 h 30". Overflow past 100 %: second thinner lap in `--st-live`. `role="img"` with full text label; numbers are real text.

### 8.13 Project breakdown row
Colour dot (10 px) · name + client · horizontal bar (height 8, radius 2, track `--st-bg-3`, fill project colour, width = share of week) · hours (mono, right aligned) · % (text-3). Sorted descending (as the API). Row is a button that filters the week to that project (chip appears).

### 8.14 Stat tile
Eyebrow label (mono 11) + value (display 800, 48 px) + delta line (mono 12, `--st-live-text` for positive vs target, `--st-warn-text` for under). Used: *Logged*, *Target*, *Avg/day*, *Busiest day*.

### 8.15 Empty / loading / error states
| State | Pattern |
|---|---|
| **Empty** | 3 stepped blocks glyph (accent, low-contrast), title (display 24 uppercase), one sentence (text-2), one primary action. E.g. Projects: "No projects yet. Create one to start tracking." [New project] |
| **Loading** | skeletons replicate final geometry (never spinners on content); shimmer = linear gradient sweep 1.4 s; buttons use the stepped 3-dot loader; initial app boot shows the logo mark with stepped fill |
| **Error (section)** | danger-soft card, icon, problem `title` as heading and `detail` as text from the RFC 7807 response, **Retry** button; `code` shown in mono 11 for support (e.g. `RANGE_TOO_LARGE`) |
| **Error (field)** | inline under field (see Input) |
| **Offline** | warn chip in topbar: "Offline — changes queue"; nothing blocks |
| **Not found / 401** | full-page variant of empty: "That page isn't on the track." / session expired → redirect to login with toast |

### 8.16 Auth screens
Split layout ≥ 1024: left = brand panel (grain, contour/telemetry grid, giant stepped STINT numerals "96 × 15", tagline "Every quarter hour, accounted for."), right = form card 400 px. < 1024: brand collapses to a 120 px header strip. Fields: email, password (show/hide toggle), name + confirm on register; inline validation on blur, submit disabled only while loading; link between login ⇄ register. Password rules shown as a checklist, not a surprise error.

### 8.17 Export dialog
Format segmented control (CSV | JSON), range (this week / this month / custom from–to, default current week, max 366 days — over that, the contract's `RANGE_TOO_LARGE` is shown inline under the date fields), project select ("All projects" or one project — the endpoint takes a single `projectId`), live preview (first 6 rows in a mono table with the contract's CSV columns `date,start,end,durationMinutes,project,client,note`, "+ 42 more rows"), primary **Export** (`GET /reports/export?from&to&format&projectId`, saved as `stint-<from>_<to>.<ext>`), secondary **Copy** (to clipboard).

### 8.18 Connection chip (realtime)
Topbar chip: `Live` (mint dot, pulse) · `Reconnecting…` (warn, stepped dots) · `Offline` (danger-text icon). Click shows details popover (last sync time). Announced politely on change.

---

## 9. Keyboard & accessibility

**Standards:** WCAG 2.2 AA. Text contrast ≥ 4.5:1 (3:1 for ≥ 24 px/bold ≥ 18.5 px), UI boundaries and graphics ≥ 3:1 — **enforced by `node design/tools/check-contrast.mjs`** (212 pairs across both themes; must stay green). Target size ≥ 44 px on touch (24 px minimum on desktop, WCAG 2.5.8).

**Focus:** `:focus-visible` shows `--st-focus-ring` (2 px gap in the surface colour + 2 px `--st-focus`), never `outline: none` without replacement. Focus order = visual order. Skip link "Skip to content" first in DOM. After route change focus moves to the page `<h1>` (`tabindex="-1"`).

**Landmarks:** `<header>` topbar, `<nav aria-label="Primary">` rail/tab bar (`aria-current="page"`), `<main id="main">`, dock as `<section aria-label="Timer">`, toasts in `role="status"` region.

**Global shortcuts** (disabled while typing in a field; listed in a `?` dialog)
| Key | Action |
|---|---|
| `g d` / `g w` / `g p` | go to Day / Week / Projects |
| `t` | start/stop timer |
| `[` / `]` | previous / next day (or week) |
| `.` | jump to today |
| `e` | open Export |
| `?` | shortcut help |

**Day grid keyboard (roving tabindex; the grid is `role="application"` with an instructions `aria-describedby`)**
| Key | Action |
|---|---|
| `↑` / `↓` | move slot cursor ±15 min (focus ring on the slot, mono time announced) |
| `PgUp` / `PgDn` | ±1 h |
| `Home` / `End` | jump to 06:00 / now |
| `Shift+↑/↓` | extend selection |
| `Enter` / `Space` | commit selection with active project (or open entry if cursor is on one) |
| `Esc` | cancel selection / close popover |
| `Delete` / `Backspace` | delete entry under cursor (toast with Undo) |
| `1`–`9` | choose active project |
| `Shift+←/→` on an entry | shorten / lengthen the end by 15 min |
| `Alt+Shift+←/→` on an entry | move the start earlier / later by 15 min |
| `Alt+↑/↓` on an entry | move the whole entry by 15 min |
Every pointer interaction has this equivalent. Painting announces via a polite live region: "Selected 09:00 to 10:15, 1 hour 15 minutes".

**Screen readers:** icons `aria-hidden` unless standalone; charts = `role="img"` + text alternative + hidden data table; the timer announces start/stop, not every second; dialogs/sheets trap focus; toasts don't steal focus (errors use `role="alert"`).

**Colour:** never colour-only — status has icon/text, project has name label, selected state has outline + check.

**Reduced motion / transparency / contrast:** see §6; `prefers-contrast: more` bumps `--st-line-*` ×1.6 and removes grain; `forced-colors: active` falls back to system colours (borders on entries, `ButtonText` outlines, `Highlight` for selection).

**Touch:** pointer events with `touch-action: none` on the grid *only while a paint gesture is active*; vertical scroll remains the default — painting on touch starts after a 180 ms press-hold (haptic-style scale feedback), or via a visible "Paint mode" toggle chip above the grid. Pinch is untouched.

**Forms:** labels always visible (no placeholder-only), `autocomplete` attributes on auth, errors linked via `aria-describedby`, first invalid field focused on submit.

---

## 10. Implementation notes for the Angular port (WP4)

- Import `design/tokens.css` into global styles (copy to `apps/web/src/styles/tokens.css`, keep names untouched). Add the 3 fontsource packages. Set `<html data-theme="dark">` in `index.html` to avoid a flash; a small inline script reads `localStorage['stint.theme']` before first paint.
- Components consume tokens only. Prefer plain CSS custom properties over SCSS variables so theme switching has no rebuild.
- Port the prototype's CSS class names (`st-btn`, `st-card`, …) 1:1 to component styles; the prototype's CSS is intentionally token-driven and framework-free.
- Day grid: render slots as a CSS grid (96 rows × `--st-slot-h`), entries absolutely positioned by `top = startMinute/15 × slot`, `height = durationMinutes/15 × slot`. Pointer logic in a directive; commit through the API's `POST /entries` (the contract rejects overlaps — surface `ENTRY_OVERLAP` as the warn flash).
- Project colour on-fill rule (§2.4) must live in one pure function `onColor(hex)`.
- Realtime: connection chip + timer dock bind to the signals fed by the WebSocket service; clients tick locally from `startedAt` corrected by the `serverTime` skew.
