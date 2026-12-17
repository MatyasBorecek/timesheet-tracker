---
name: contract-change
description: Contract-first flow for adding or changing a Stint API endpoint or payload — edit contract/openapi.yaml, lint, regenerate the Angular client, implement in the Dart API, add contract tests. Use whenever an endpoint, request/response shape, error code or realtime event changes.
---

# Contract change

1. Edit `contract/openapi.yaml` (OpenAPI 3.0.3). Reuse components; new error codes go into `ErrorCode`
   and the relevant `responses` description. Realtime payloads: `RealtimeEvent` + `docs/realtime.md`.
2. `npm run lint:contract` at repo root — must pass.
3. If `apps/web` exists: `cd apps/web && npm run gen:client`; fix compile errors in the web app.
4. Implement in `apps/api` (router → service → repository), shared types/rules in `packages/stint_core`.
5. Add API tests that hit the new route in-process and validate the response against the contract.
6. Mention the contract change in the commit subject, e.g. `feat(api)!: …` for breaking changes.
