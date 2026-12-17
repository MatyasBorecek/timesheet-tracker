# Stint — timesheet (Dart API + Angular web)

Read `docs/ARCHITECTURE.md` before changing structure. Work packages and path ownership: `docs/ROADMAP.md`.

## Layout
- `contract/openapi.yaml` — **source of truth** for the REST API and realtime payloads. API changes start here.
- `packages/stint_core` — pure Dart domain: models, 15-min grid math, timer booking. No IO.
- `apps/api` — Dart `shelf` server, drift/SQLite, JWT, WebSocket hub. See `apps/api/CLAUDE.md`.
- `apps/web` — Angular app with a generated client. See `apps/web/CLAUDE.md`.
- `design/` — design system (tokens, specs, prototype). UI must follow it.
- `docs/adr/` — decisions. Add an ADR when you make a decision that a future reader would question.

## Toolchain (Windows dev box)
- Dart 3.14 via winget. If `dart` is not on PATH in your shell, use
  `$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Google.DartSDK_Microsoft.Winget.Source_8wekyb3d8bbwe\dart-sdk\bin\dart.exe`
  (or refresh PATH: `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`).
- Node 24 / npm 11. Docker is available. No `gh` CLI — push with plain git.

## Commands
| What | Command |
|---|---|
| Dart deps (workspace) | `dart pub get` (repo root) |
| API dev server | `dart run apps/api/bin/server.dart` (port 8080) |
| API + core tests | `dart test apps/api` · `dart test packages/stint_core` |
| Dart lint | `dart analyze` · `dart format .` |
| drift codegen | `cd apps/api && dart run build_runner build -d` |
| Web dev | `cd apps/web && npm start` (proxy `/api` → 8080, incl. WS) |
| Web tests / lint / build | `cd apps/web && npm test` · `npm run lint` · `npm run build` |
| Regenerate TS client | `cd apps/web && npm run gen:client` |
| Contract lint | `npm run lint:contract` (repo root) |

## Rules
- Contract-first: change `contract/openapi.yaml` → regenerate client → implement server → tests. Use the `contract-change` skill.
- Never hand-edit `apps/web/src/app/core/api/generated/**` or drift `*.g.dart`.
- Errors are RFC 7807 problem+json with a `code` from `ErrorCode` in the contract.
- Dart: sound null safety, no `dynamic` leaking out of JSON parsing, `final` by default, no `print` (use `package:logging`).
- Angular: standalone, signals, `inject()`, `OnPush`/zoneless, built-in control flow, no `any`.
- Keep commits small and conventional (`feat(api): …`, `fix(web): …`, `test(core): …`, `docs: …`).
- **No AI attribution** anywhere (no `Co-Authored-By` trailers, no "Generated with" lines).
- Code, comments, commits and docs in English.

## Definition of Done (every work package)
Run the `deliver` skill: (1) fresh `code-reviewer` agent reviews the diff, fix what it finds,
(2) tests for all happy paths + key alternative flows, everything green, (3) commit & push.

## Subagents
Never run subagents on the `fable` model. Use `opus` for review/design judgement, `sonnet` for
mechanical work (test scaffolding, renames, lookups). Agent definitions in `.claude/agents/` pin this.

## Git
- Work on a feature branch (`feat/<wp>`), never commit directly on `main` except for the foundation.
- Integrate by rebasing onto `origin/main` and fast-forwarding `main` (`git push origin HEAD:main`)
  once the `deliver` checks pass. Never force-push `main`.
