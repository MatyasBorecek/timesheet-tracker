# ADR 0002 — `shelf` + `shelf_router` instead of `dart_frog`

**Status:** accepted · 2026-12-17

## Context
Both are viable. dart_frog adds file-based routing and code generation; shelf is the
low-level, well-understood standard that dart_frog itself builds on.

## Decision
Use `shelf`, `shelf_router`, `shelf_web_socket`. Explicit wiring in `bin/server.dart`.

## Consequences
+ Learning goal: see middleware, handlers and the event loop without magic.
+ In-process testing: the whole app is a `Handler` you can call without a socket.
+ No build_runner step for routing (drift still uses build_runner).
− A bit more boilerplate for routing and DI (constructor injection, no framework).
