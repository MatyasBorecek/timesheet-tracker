/** Calendar helpers on ISO `YYYY-MM-DD` strings (local wall-clock dates, no time zones). */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number): string => String(value).padStart(2, '0');

export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parses a strict ISO date; returns `null` for malformed or non-existent dates (2025-02-30). */
export function parseIsoDate(value: string | null | undefined): Date | null {
  const match = value ? ISO_DATE.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

export function isIsoDate(value: string | null | undefined): value is string {
  return parseIsoDate(value) !== null;
}

export function todayIso(nowMs: number): string {
  return toIsoDate(new Date(nowMs));
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  if (!date) throw new Error(`Invalid ISO date: ${iso}`);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  if (!a || !b) throw new Error(`Invalid ISO date: ${from} / ${to}`);
  return Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
      86_400_000,
  );
}

/** Monday of the ISO week containing `iso`. */
export function mondayOf(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) throw new Error(`Invalid ISO date: ${iso}`);
  return addDays(iso, -((date.getDay() + 6) % 7));
}

export function isMonday(iso: string): boolean {
  return parseIsoDate(iso)?.getDay() === 1;
}

export function monthRange(iso: string): { from: string; to: string } {
  const date = parseIsoDate(iso);
  if (!date) throw new Error(`Invalid ISO date: ${iso}`);
  return {
    from: toIsoDate(new Date(date.getFullYear(), date.getMonth(), 1)),
    to: toIsoDate(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
  };
}

/** The UI is English, so dates are too, whatever the browser locale is. */
export const DATE_LOCALE = 'en-GB';

export function formatDateLong(iso: string, locale = DATE_LOCALE): string {
  const date = parseIsoDate(iso);
  return date
    ? date.toLocaleDateString(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : iso;
}

export function formatDateShort(iso: string, locale = DATE_LOCALE): string {
  const date = parseIsoDate(iso);
  return date
    ? date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'numeric' })
    : iso;
}

/** `75` → `1:15`. */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

/** `3725` → `01:02:05`. */
export function formatClock(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** Minute of day → `HH:MM` (1440 → `24:00`). */
export function minuteToTime(minute: number): string {
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

/** `HH:MM` → minute of day; `null` when malformed. Accepts `24:00`. */
export function timeToMinute(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minute = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && minute <= 1440 ? minute : null;
}

/** `75` → `1 h 15`, `45` → `45 min`, `120` → `2 h` (the design system's duration format). */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${pad(m)}`;
}

/** ISO-8601 week number (weeks start Monday; week 1 holds the first Thursday). */
export function isoWeekNumber(iso: string): number {
  const thursday = addDays(mondayOf(iso), 3);
  const week1Monday = mondayOf(`${thursday.slice(0, 4)}-01-04`);
  return 1 + Math.floor(daysBetween(week1Monday, mondayOf(iso)) / 7);
}

/** Weekday name (`Thursday`, or `Thu` with `short`). */
export function weekdayName(
  iso: string,
  style: 'long' | 'short' = 'long',
  locale = DATE_LOCALE,
): string {
  const date = parseIsoDate(iso);
  return date ? date.toLocaleDateString(locale, { weekday: style }) : iso;
}

/** Day of month as a number (`2025-12-18` → 18). */
export function dayOfMonth(iso: string): number {
  return parseIsoDate(iso)?.getDate() ?? 0;
}
