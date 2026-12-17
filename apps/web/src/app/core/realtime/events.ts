import type { Project, TimeEntry, TimerState } from '../api/generated';

/** Data events the stores react to (discriminated by `type`). */
export type StintEvent =
  | { type: 'timer.updated'; sentAt: string; timer: TimerState }
  | { type: 'entry.created' | 'entry.updated'; sentAt: string; entry: TimeEntry }
  | { type: 'entry.deleted'; sentAt: string; id: string }
  | { type: 'project.upserted'; sentAt: string; project: Project }
  | { type: 'project.deleted'; sentAt: string; id: string };

/** Protocol frames handled inside the realtime service itself. */
export interface ControlFrame {
  type: 'auth.ok' | 'pong';
  sentAt: string;
}

export type RealtimeFrame = StintEvent | ControlFrame;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasString(value: unknown, key: string): boolean {
  return isRecord(value) && typeof value[key] === 'string';
}

/** Parses one text frame; returns `null` for anything that is not a well-formed known frame. */
export function parseRealtimeFrame(raw: unknown): RealtimeFrame | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(data) || typeof data['type'] !== 'string') return null;
  const sentAt = typeof data['sentAt'] === 'string' ? data['sentAt'] : new Date().toISOString();

  switch (data['type']) {
    case 'auth.ok':
    case 'pong':
      return { type: data['type'], sentAt };
    case 'timer.updated': {
      const timer = data['timer'];
      return isRecord(timer) && typeof timer['running'] === 'boolean'
        ? { type: 'timer.updated', sentAt, timer: timer as unknown as TimerState }
        : null;
    }
    case 'entry.created':
    case 'entry.updated': {
      const entry = data['entry'];
      return hasString(entry, 'id') && hasString(entry, 'date')
        ? { type: data['type'], sentAt, entry: entry as unknown as TimeEntry }
        : null;
    }
    case 'entry.deleted':
    case 'project.deleted':
      return typeof data['id'] === 'string' ? { type: data['type'], sentAt, id: data['id'] } : null;
    case 'project.upserted': {
      const project = data['project'];
      return hasString(project, 'id')
        ? { type: 'project.upserted', sentAt, project: project as unknown as Project }
        : null;
    }
    default:
      return null;
  }
}
