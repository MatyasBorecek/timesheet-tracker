# Realtime protocol — `GET /api/v1/ws`

JSON text frames. Payload schemas: `RealtimeEvent` / `RealtimeCommand` in `contract/openapi.yaml`.

## Handshake
1. Client opens the socket (no token in the URL — keeps tokens out of access logs).
2. First client frame **must** be `{"type":"auth","token":"<access JWT>"}` within **5 s**.
3. Server replies `{"type":"auth.ok","sentAt":"…"}` and immediately sends the current
   `timer.updated` snapshot.
4. Invalid/expired token or timeout → server closes with code **4401**. The client refreshes
   the access token via REST and reconnects.

## Server → client events
| type | payload field | when |
|---|---|---|
| `auth.ok` | – | after successful auth |
| `timer.updated` | `timer` | start / update / stop / discard, and right after `auth.ok` |
| `entry.created` | `entry` | manual create or timer stop |
| `entry.updated` | `entry` | patch |
| `entry.deleted` | `id` | delete |
| `project.upserted` | `project` | create / update / archive |
| `project.deleted` | `id` | delete |
| `pong` | – | reply to `ping` |

Events are delivered to **every socket of the same user**, including the one whose REST call
caused the change (clients de-duplicate by id/updatedAt). Events are emitted only after the DB
transaction commits.

## Keep-alive
- Client sends `{"type":"ping"}` every 25 s; server answers `pong`.
- Server closes sockets silent for > 60 s (code 4408).
- Reconnect: exponential backoff 0.5 s → 30 s with jitter; on reconnect the client re-fetches
  the visible data (events are not replayed).

## Behaviour notes
- The access token is verified **at handshake only**; an authenticated socket stays open after the token
  expires. Clients refresh their token before reconnecting.
- A repeated `auth` frame after authentication is ignored; any unknown `type` closes with 4400.
- The `timer.updated` snapshot after `auth.ok` is best effort: if reading it fails the error is logged
  and the socket stays open (clients also fetch `GET /timer` on connect).
- `DELETE /timer` emits `timer.updated` only if a timer was running. Stopping a timer emits
  `timer.updated` (idle) first, then one `entry.created` per booked entry.

## Close codes
| code | meaning |
|---|---|
| 4400 | malformed frame |
| 4401 | invalid/expired token at handshake, a first frame that is not `auth`, or no `auth` within 5 s |
| 4408 | idle timeout |
| 1000 | server shutting down (reason text `server shutting down`; the Dart `web_socket` package cannot send 1001) — reconnect with backoff |
