# Stint

> One uninterrupted run. A timesheet with 15-minute day blocks, a live timer synced across every
> open tab, a weekly summary against your target, and export.

| | |
|---|---|
| **API** | Dart · `shelf` · drift/SQLite · JWT (rotating refresh) · WebSocket |
| **Web** | Angular (signals, zoneless) · client generated from OpenAPI |
| **Contract** | [`contract/openapi.yaml`](contract/openapi.yaml) — single source of truth |
| **Later** | Flutter app sharing `packages/stint_core` with the server |

## Docs
- [Architecture](docs/ARCHITECTURE.md) — C4 views, data model, flows, quality strategy
- [Realtime protocol](docs/realtime.md)
- [Decisions (ADRs)](docs/adr/)
- [Roadmap & work packages](docs/ROADMAP.md)
- [Design system](design/) (from WP2)

## Quick start
```bash
dart pub get
dart run apps/api/bin/server.dart          # http://localhost:8080/api/v1/health
cd apps/web && npm install && npm start    # http://localhost:4200
```

## Run with Docker
```bash
docker compose up --build        # web + API on http://localhost:8080
```
nginx serves the SPA and proxies `/api` (incl. the WebSocket on `/api/v1/ws`) to the API container, so
everything is same-origin. SQLite lives on the named volume `stint-data`.

| Variable | Default | Meaning |
|---|---|---|
| `STINT_WEB_PORT` | `8080` | Host port of the web container |
| `STINT_WEB_BIND` | `127.0.0.1` | Host interface to publish on. The dev defaults (`STINT_ENV=dev`, public JWT secret) are not safe to expose: only use `0.0.0.0` together with `STINT_ENV=prod` and a real `STINT_JWT_SECRET` |
| `STINT_ENV` | `dev` | `prod` enforces a real `STINT_JWT_SECRET` and secure cookies |
| `STINT_JWT_SECRET` | insecure dev default | **Set it** (≥ 32 chars) whenever `STINT_ENV=prod` |
| `STINT_COOKIE_SECURE` | follows `STINT_ENV` | Set `false` to run `STINT_ENV=prod` over plain HTTP locally |

See [`.env.example`](.env.example). Reset the data with `docker compose down -v`.

## End-to-end tests
Playwright suite in [`e2e/`](e2e/) (page objects in `e2e/pages`), run against a running stack:
```bash
docker compose up --build --detach --wait
cd e2e && npm ci && npx playwright install chromium && npm test
```
`E2E_BASE_URL` points it elsewhere (default `http://localhost:8080`). Each test registers its own user.

## How this repo is built
The repo is AI-driven: Claude Code sessions work as a small team on parallel work packages.
Conventions in [`CLAUDE.md`](CLAUDE.md); roles in [`.claude/agents`](.claude/agents); the
Definition of Done is the [`deliver`](.claude/skills/deliver/SKILL.md) skill — independent review →
tests → commit & push.
