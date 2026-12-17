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

## How this repo is built
The repo is AI-driven: Claude Code sessions work as a small team on parallel work packages.
Conventions in [`CLAUDE.md`](CLAUDE.md); roles in [`.claude/agents`](.claude/agents); the
Definition of Done is the [`deliver`](.claude/skills/deliver/SKILL.md) skill — independent review →
tests → commit & push.
