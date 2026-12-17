# ADR 0003 — Entries are stored on a local wall-clock 15-minute grid

**Status:** accepted · 2026-12-17

## Decision
A time entry is `date (YYYY-MM-DD) + startMinute (0..1425, %15) + durationMinutes (%15)` in the
user's local time. No UTC instants for entries. Overlaps on the same date are rejected (409
`ENTRY_OVERLAP`). Only the timer stores an instant (`startedAt`, UTC) plus the client's
`utcOffsetMinutes`, converted once at stop time by `stint_core.bookTimer`.

## Consequences
+ The grid is a data invariant; UI and summaries become simple integer math.
+ No IANA tz database on the server.
− A user who travels across time zones sees entries in the local time they were logged in.
  Acceptable for a personal timesheet.
