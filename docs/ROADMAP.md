# Roadmap & work packages

Each work package (WP) is delivered by one Claude Code session on its own branch, ends with the
`deliver` skill (review agent → tests → commit & push) and owns a **disjoint set of paths**.

## Wave 0 — Foundation (control session) ✅
Architecture, ADRs, OpenAPI contract, AI workspace (`CLAUDE.md`, `.claude/`), CI skeleton.

## Wave 1 — in parallel
| WP | Branch | Owns | Done when |
|---|---|---|---|
| **WP1 Core + API** | `feat/api` | `pubspec.yaml` (workspace), `packages/stint_core/**`, `apps/api/**` | All contract endpoints + WS implemented, drift schema + migrations, contract tests green, `dart analyze` clean |
| **WP2 Design system** | `feat/design` | `design/**` | Tokens, type scale, motion, component specs, hi-fi HTML prototype of all key screens, published for review |
| **WP3 Web foundation** | `feat/web-core` | `apps/web/**` | Angular app, generated client, auth (interceptor + refresh), realtime service, stores, routing, functional (unstyled-ish) screens, unit tests |

## Wave 2
| WP | Branch | Owns | Done when |
|---|---|---|---|
| **WP4 Web UI** | `feat/web-ui` | `apps/web/src/**` (UI), `apps/web/src/styles/**` | Design from `design/` applied to every screen: day grid drag-paint, timer dock, week dashboard, export, auth; responsive, a11y AA |

## Wave 3
| WP | Branch | Owns | Done when |
|---|---|---|---|
| **WP5 E2E + delivery** | `feat/e2e` | `e2e/**`, `docker-compose.yml`, `apps/*/Dockerfile`, `.github/workflows/**` | Playwright happy paths green against the real stack, `docker compose up` works, CI green |

## Later
- **WP6 Flutter client** (`apps/mobile`) reusing `packages/stint_core`.
- Keyboard-first logging (command palette), project budgets, iCal export, PWA install.
