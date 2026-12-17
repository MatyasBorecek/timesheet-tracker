# ADR 0001 — Monorepo, contract-first API

**Status:** accepted · 2026-12-17

## Context
Three clients of one API (web now, Flutter later, tests always) must not drift apart.

## Decision
One repository. `contract/openapi.yaml` (OpenAPI 3.0.3) is written **before** code. The Angular
client is generated from it; the backend is verified against it by contract tests that validate
real responses against the schemas. Any API change starts with a contract change in the same commit.

## Consequences
+ Types on the web are never hand-written; breaking changes show up as compile errors.
+ Reviewers read one YAML diff to understand an API change.
− The contract must be kept lint-clean (`npm run lint:contract`).
