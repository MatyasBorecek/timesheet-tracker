import { ExportJson } from '../../core/api/generated';
import { minuteToTime } from '../../shared/dates';

/** The contract's CSV columns, in order. */
export const EXPORT_COLUMNS = [
  'date',
  'start',
  'end',
  'durationMinutes',
  'project',
  'client',
  'note',
] as const;

export type ExportRow = Record<(typeof EXPORT_COLUMNS)[number], string | number>;

/** Entries of an export as flat rows (sorted by date, then start), the way the CSV lists them. */
export function exportRows(data: ExportJson): ExportRow[] {
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  return [...data.entries]
    .sort((a, b) => (a.date === b.date ? a.startMinute - b.startMinute : a.date < b.date ? -1 : 1))
    .map((e) => {
      const project = projects.get(e.projectId);
      return {
        date: e.date,
        start: minuteToTime(e.startMinute),
        end: minuteToTime(e.startMinute + e.durationMinutes),
        durationMinutes: e.durationMinutes,
        project: project?.name ?? '',
        client: project?.clientName ?? '',
        note: e.note ?? '',
      };
    });
}

export function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvLine(row: ExportRow): string {
  return EXPORT_COLUMNS.map((c) => csvCell(row[c])).join(',');
}
