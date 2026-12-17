# ADR 0004 — JWT access tokens + rotating refresh tokens

**Status:** accepted · 2026-12-17

## Decision
- Access: JWT HS256, 15 min, claims `sub`, `iat`, `exp`, `jti`. Secret from `STINT_JWT_SECRET`
  (server refuses to start in prod mode with the dev default).
- Refresh: 256-bit random opaque token, stored as SHA-256 hash, 30 days, **rotated on every use**,
  grouped in a `family_id`; presenting a revoked token revokes the family.
- Web: refresh token in an httpOnly `SameSite=Strict` cookie scoped to `/api/v1/auth`; access token
  kept in memory only. Native (`X-Client-Type: native`): refresh token in the JSON body.
- Passwords: slow KDF (PBKDF2-HMAC-SHA256 ≥ 210k iterations or bcrypt cost ≥ 12) run in `Isolate.run`.
- WebSocket auth: first frame carries the access token (no tokens in URLs).

## Consequences
+ XSS cannot read the refresh token on web; stolen refresh tokens are detectable.
− Web and API must be same-site (dev proxy / nginx) for the cookie to flow.
