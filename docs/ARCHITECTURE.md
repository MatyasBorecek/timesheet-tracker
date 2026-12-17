# Stint — Architecture

> **Stint** (a racing term: one uninterrupted run on track) is a timesheet with 15-minute day blocks,
> a weekly summary, a live timer synced over WebSocket, and export. Dart backend, Angular web,
> Flutter mobile later — all sharing one contract.

## 1. Goals and non-goals

| Goals | Non-goals (for now) |
|---|---|
| Fast manual logging on a 15-min grid (click-drag to paint blocks) | Teams, approvals, invoicing |
| Live timer that is consistent across tabs/devices in real time | Offline-first sync |
| Weekly summary vs. weekly target, per project | Multi-tenant SaaS / billing |
| Export (CSV/JSON, print-ready PDF via browser) | Calendar integrations |
| Contract-first API, generated TS client, shared Dart models | Microservices |
| Learn: Dart (null safety, async, isolates), API design, JWT | |

## 2. System context (C4 L1)

```mermaid
flowchart LR
  user([Person tracking time])
  web[Angular web app<br/>apps/web]
  mobile[Flutter app<br/>apps/mobile — later]
  api[Stint API<br/>Dart + shelf<br/>apps/api]
  db[(SQLite<br/>drift)]
  user --> web
  user -.-> mobile
  web -- REST /api/v1 + WS /api/v1/ws --> api
  mobile -. REST + WS .-> api
  api --> db
```

## 3. Containers & repo layout (C4 L2)

```
timesheet-tracker/
├─ contract/openapi.yaml        ← single source of truth for REST + realtime payloads
├─ packages/
│  └─ stint_core/               ← pure Dart: models (json), 15-min grid math, booking rules
├─ apps/
│  ├─ api/                      ← Dart shelf server, drift/SQLite, JWT, WebSocket hub
│  ├─ web/                      ← Angular (standalone, signals, zoneless), generated client
│  └─ mobile/                   ← Flutter (later) — depends on packages/stint_core
├─ design/                      ← design system: tokens, specs, hi-fi prototype
├─ docs/                        ← architecture, ADRs, realtime protocol, roadmap
├─ .claude/                     ← AI workspace: agents, skills, hooks, settings
└─ pubspec.yaml                 ← Dart pub workspace (api, stint_core, mobile)
```

Why a **shared `stint_core` package**: the grid arithmetic (snapping, overlap, midnight split,
timer booking) is the domain heart. Keeping it pure Dart (no IO) makes it trivially testable and
lets the Flutter app reuse *exactly* the same rules and models as the server.

## 4. Backend components (C4 L3)

```mermaid
flowchart TB
  subgraph api[apps/api]
    direction TB
    bin[bin/server.dart<br/>config, wiring]
    mw[Middleware<br/>logging · CORS · problem+json · auth]
    routes[Routers<br/>auth · me · projects · entries · timer · reports]
    ws[RealtimeHub<br/>per-user channels]
    svc[Services<br/>AuthService · EntryService · TimerService · ReportService]
    repo[Repositories<br/>drift DAOs]
    db[(SQLite file<br/>WAL mode)]
    iso[[Isolate.run<br/>password hashing · export]]
  end
  core[packages/stint_core<br/>models · grid · booking]
  bin --> mw --> routes --> svc --> repo --> db
  svc --> ws
  svc --> core
  svc --> iso
```

Layering rules
- **Routers** parse/validate input (against the contract), call one service method, map result → JSON.
- **Services** own business rules and transactions; they emit domain events to the `RealtimeHub`
  *after* commit.
- **Repositories** are the only code that touches drift.
- **stint_core** has no dependency on shelf/drift/IO.
- CPU-heavy work (password hashing, large exports) runs in `Isolate.run` so the event loop stays
  responsive — a deliberate Dart learning goal.

## 5. Data model

```mermaid
erDiagram
  USERS ||--o{ PROJECTS : owns
  USERS ||--o{ TIME_ENTRIES : logs
  PROJECTS ||--o{ TIME_ENTRIES : groups
  USERS ||--o| TIMERS : runs
  USERS ||--o{ REFRESH_TOKENS : holds
  USERS {
    text id PK "uuid v4"
    text email UK "lower-cased"
    text password_hash
    text display_name
    int weekly_target_minutes "default 2400"
    datetime created_at
  }
  PROJECTS {
    text id PK
    text user_id FK
    text name "unique per user, case-insensitive"
    text color "#RRGGBB"
    text client_name "nullable"
    bool archived
    datetime created_at
  }
  TIME_ENTRIES {
    text id PK
    text user_id FK
    text project_id FK
    text date "YYYY-MM-DD local"
    int start_minute "0..1425, %15"
    int duration_minutes "15..1440, %15"
    text note
    text source "manual|timer"
    datetime created_at
    datetime updated_at
  }
  TIMERS {
    text user_id PK
    text project_id FK
    text note
    datetime started_at "UTC"
    int utc_offset_minutes
  }
  REFRESH_TOKENS {
    text id PK
    text user_id FK
    text family_id
    text token_hash "sha256"
    datetime expires_at
    datetime revoked_at "nullable"
  }
```

Indexes: `time_entries(user_id, date, start_minute)`, unique `projects(user_id, lower(name))`.

### Why local wall-clock grid instead of UTC instants?
A timesheet is about *the day I worked*, not about instants. Storing `date + startMinute +
durationMinutes` makes the 15-minute grid an invariant of the data (not a rendering detail),
makes overlap checks a simple interval test on one date, and avoids time-zone database
dependencies on the server. Only the live timer deals with instants, and it converts once, at
stop time, using the offset captured at start.

## 6. Key flows

### 6.1 Auth (JWT access + rotating refresh)

```mermaid
sequenceDiagram
  participant W as Web app
  participant A as API
  W->>A: POST /auth/login {email,password}
  A-->>W: 200 {accessToken (15 min), user} + Set-Cookie stint_refresh (httpOnly, 30 d)
  W->>A: GET /entries (Authorization: Bearer …)
  A-->>W: 401 TOKEN_EXPIRED
  W->>A: POST /auth/refresh (cookie)
  A-->>W: 200 new access + rotated cookie
  Note over A: reuse of a revoked refresh token ⇒ revoke the whole family
```

- Access token lives **only in memory** in the web app; refresh token is an httpOnly,
  `SameSite=Strict` cookie scoped to `/api/v1/auth`. Native clients (Flutter) send
  `X-Client-Type: native` and get the refresh token in the body (stored in secure storage).
- Passwords hashed with a slow KDF in an isolate. JWT secret from env `STINT_JWT_SECRET`.

### 6.2 Live timer over WebSocket

```mermaid
sequenceDiagram
  participant T1 as Tab 1
  participant T2 as Tab 2 / phone
  participant A as API
  T1->>A: WS connect /api/v1/ws, {"type":"auth","token":…}
  T2->>A: WS connect + auth
  T1->>A: POST /timer/start {projectId, utcOffsetMinutes}
  A-->>T1: 201 TimerState
  A--)T1: timer.updated
  A--)T2: timer.updated (T2 starts ticking locally)
  T2->>A: POST /timer/stop
  A-->>T2: 200 {timer: idle, entries:[…]}
  A--)T1: timer.updated + entry.created ×n
```

Commands go over REST (idempotent-ish, easy to test, typed by the generated client);
the WebSocket is a **server → client event stream** only (plus auth/ping). Clients tick
locally from `startedAt` corrected by `serverTime` skew — the server never sends ticks.
Protocol details: [realtime.md](realtime.md).

### 6.3 Timer booking (stop)

Implemented in `stint_core` as a pure function `bookTimer(startedAt, stoppedAt, offset, occupied)`:
1. Local start = `startedAt + offset`, floored to 15 min.
2. Duration = elapsed rounded to nearest 15 min, minimum 15.
3. Split the span at local midnight(s).
4. Subtract slots already occupied on each date → 0..n entries with `source: timer`.

## 7. Frontend architecture (Angular)

- Standalone components, **signals** for state, zoneless change detection, new control flow.
- `core/api/generated` — output of `ng-openapi-gen` from `contract/openapi.yaml` (never hand-edited).
- `core/auth` — in-memory token store, HTTP interceptor (attach + single-flight refresh on 401).
- `core/realtime` — WebSocket service with auth handshake, exponential backoff reconnect,
  exposes `events$`; stores react to events so all tabs stay consistent.
- Feature areas: `day` (96-slot grid, drag to paint/resize), `week` (summary, bars, target ring),
  `timer` (global dock, always visible), `projects`, `export`, `auth`.
- State: small signal stores per feature (`EntriesStore`, `TimerStore`, `ProjectsStore`),
  optimistic updates with rollback on API error.
- Design system from `design/` → CSS custom properties + a few primitive components.

## 8. Quality strategy

| Layer | Tooling | What |
|---|---|---|
| `stint_core` | `package:test` | grid math, booking rules — property-style edge cases (midnight, DST-like offsets, overlaps) |
| `apps/api` | `package:test` + in-memory SQLite | handler/integration tests over real HTTP (`shelf` `Handler` in-process), WS tests, **contract tests** (responses validated against `openapi.yaml`) |
| `apps/web` | Vitest/Karma (Angular default) | stores, interceptors, grid interactions |
| E2E | Playwright | happy paths: register → log blocks → timer across two tabs → week → export |
| Contract | Redocly lint | `npm run lint:contract` |

Definition of Done for every work package: **code review agent → tests (happy + alternative
flows) → commit & push** (see `.claude/skills/deliver`).

## 9. Deployment (local first)

- `docker compose up` → `api` (Dart AOT binary, SQLite on a volume) + `web` (static build behind nginx,
  proxying `/api` incl. WebSocket upgrade).
- Dev: `dart run apps/api/bin/server.dart` + `ng serve` with a proxy to `localhost:8080`.

## 10. Roadmap / extension

See [ROADMAP.md](ROADMAP.md). The Flutter client depends on `packages/stint_core` for models and
grid rules and talks to the same REST + WS contract.

## ADRs
See [docs/adr](adr/).
