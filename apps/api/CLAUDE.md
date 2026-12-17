# apps/api — Stint API (Dart, shelf, drift/SQLite)

Contract: `contract/openapi.yaml` is the source of truth. Realtime protocol: `docs/realtime.md`. Auth: `docs/adr/0004-*`.

## Commands
| What | Command |
|---|---|
| Run (dev, port 8080) | `dart run apps/api/bin/server.dart` (repo root) |
| Tests | `cd apps/api && dart test` — **run from `apps/api`, not the repo root** |
| Analyze / format | `dart analyze --fatal-infos` · `dart format .` (repo root) |
| drift codegen | `cd apps/api && dart run build_runner build -d` (generated `*.g.dart` is committed) |
| Docker | `docker build -f apps/api/Dockerfile -t stint-api .` (repo root as context) |

Why tests run from `apps/api`: the sqlite3 native-assets build hook only materialises
`sqlite3.dll`/`.so` for the package you run from; from the workspace root every DB request fails with a 500
(`Failed to load dynamic library sqlite3`).

## Configuration (env)
`STINT_ENV` (`dev`|`test`|`prod`), `STINT_HOST` (default 127.0.0.1), `PORT` (8080), `STINT_DB_PATH`
(`data/stint.db`), `STINT_JWT_SECRET` (**required, ≥ 32 chars, in prod**), `STINT_CORS_ORIGINS`
(comma-separated; dev default `http://localhost:4200`), `STINT_COOKIE_SECURE`, `STINT_LOG_LEVEL`.

## Layout (`lib/src`)
- `http/` — middleware (logging, CORS, error → problem+json), bearer auth, body/query validation helpers.
- `routes/` — thin handlers: parse + validate input, call a service, shape the response. No SQL here.
- `services/` — business rules (timer booking, overlap, refresh rotation, reports, export). Mutations go through
  `UnitOfWork`, which wraps the DB transaction and publishes realtime events **after commit**.
- `repositories/` — drift queries only. `db/` — tables, `database.dart`, generated `database.g.dart`.
- `realtime/` — `RealtimeHub` (WebSocket, per-user fan-out) behind the `EventPublisher` interface.
- Pure domain logic (grid math, `bookTimer`, models, JSON codecs) lives in `packages/stint_core` — do not duplicate it here.

## Conventions
- Every error is `ApiException(status, ErrorCode, title)` → RFC 7807 `application/problem+json` with `code`.
  Unknown/foreign ids are always **404** (never 403) so ids of other users cannot be probed.
- All times come from the injected `Clock` (never `DateTime.now()` in services) — tests drive a `FakeClock`.
- Validation collects all problems into `errors[] {field, message}` and returns 400 `VALIDATION_FAILED`.
- Logging via `package:logging`; never `print`; never log tokens, passwords or note contents.
- Schema change → bump `currentSchemaVersion`, add a migration step, regenerate drift, add a migration test.

## Tests (`test/`)
- Handler tests run in-process on an in-memory DB (`support/test_app.dart`: `TestApp`, `Session`, `FakeClock`).
- **Every JSON response is validated against `contract/openapi.yaml`** by `support/contract.dart`
  (status documented, content type documented, body matches schema). A failing check means the code or the
  contract is wrong — fix the contract first if it is a genuine defect.
- `platform_test.dart` asserts that every contract operation is routed.
- `ws_test.dart` serves the app on an ephemeral port and talks real WebSockets.
- Access tokens live 15 min: tests that advance the clock further use `testConfig().copyWith(accessTokenTtl: …)`.

## Known limits / deliberate decisions
- No login/register rate limiting and no cap on concurrent PBKDF2 isolates — leave to the reverse proxy for now.
- Stopping a timer books time even if its project was archived meanwhile (archiving does not touch a running timer);
  PATCH of an entry on an archived project is allowed.
- A timer forgotten for days books one entry per day on stop (no upper bound on the span).
- Inside the 10 s refresh-reuse grace window every replay of a just-rotated token mints a new token of the family.
- WebSocket sessions end at the access token's `exp` (close 4401); clients refresh and reconnect.
