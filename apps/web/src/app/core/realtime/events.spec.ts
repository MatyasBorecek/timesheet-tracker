import { parseRealtimeFrame } from './events';

const sentAt = '2025-03-24T09:00:00.000Z';
const entry = { id: 'e1', date: '2025-03-24', projectId: 'p1', startMinute: 540 };
const project = { id: 'p1', name: 'Stint', color: '#336699' };
const timer = { running: true, projectId: 'p1' };

describe('parseRealtimeFrame', () => {
  it.each([
    ['auth.ok', { type: 'auth.ok', sentAt }],
    ['pong', { type: 'pong', sentAt }],
    ['timer.updated', { type: 'timer.updated', sentAt, timer }],
    ['timer.updated (stopped)', { type: 'timer.updated', sentAt, timer: { running: false } }],
    ['entry.created', { type: 'entry.created', sentAt, entry }],
    ['entry.updated', { type: 'entry.updated', sentAt, entry }],
    ['entry.deleted', { type: 'entry.deleted', sentAt, id: 'e1' }],
    ['project.upserted', { type: 'project.upserted', sentAt, project }],
    ['project.deleted', { type: 'project.deleted', sentAt, id: 'p1' }],
  ])('parses a valid %s frame from text', (_label, frame) => {
    expect(parseRealtimeFrame(JSON.stringify(frame))).toEqual(frame);
  });

  it('accepts an already-decoded object', () => {
    expect(parseRealtimeFrame({ type: 'entry.deleted', sentAt, id: 'e1' })).toEqual({
      type: 'entry.deleted',
      sentAt,
      id: 'e1',
    });
  });

  it('drops unknown members of control frames', () => {
    expect(parseRealtimeFrame({ type: 'pong', sentAt, extra: 1 })).toEqual({
      type: 'pong',
      sentAt,
    });
  });

  it('fills sentAt with an ISO timestamp when missing', () => {
    const frame = parseRealtimeFrame({ type: 'pong' });
    expect(frame?.type).toBe('pong');
    expect(Number.isNaN(Date.parse(frame?.sentAt ?? ''))).toBe(false);
  });

  it.each([
    ['non-JSON text', 'hello'],
    ['JSON null', 'null'],
    ['a JSON array', '[]'],
    ['a number', 7],
    ['null', null],
    ['a Blob-like binary payload', new ArrayBuffer(4)],
    ['missing type', { sentAt }],
    ['non-string type', { type: 1, sentAt }],
    ['unknown type', { type: 'entry.exploded', sentAt }],
    ['client command echoed', { type: 'ping', sentAt }],
    ['timer.updated without timer', { type: 'timer.updated', sentAt }],
    [
      'timer.updated with non-boolean running',
      { type: 'timer.updated', sentAt, timer: { running: 'yes' } },
    ],
    ['entry.created without entry', { type: 'entry.created', sentAt }],
    ['entry.created without id', { type: 'entry.created', sentAt, entry: { date: '2025-03-24' } }],
    ['entry.updated without date', { type: 'entry.updated', sentAt, entry: { id: 'e1' } }],
    ['entry.deleted without id', { type: 'entry.deleted', sentAt }],
    ['entry.deleted with numeric id', { type: 'entry.deleted', sentAt, id: 1 }],
    ['project.upserted without project', { type: 'project.upserted', sentAt }],
    [
      'project.upserted with project array',
      { type: 'project.upserted', sentAt, project: [project] },
    ],
    ['project.deleted without id', { type: 'project.deleted', sentAt }],
  ])('returns null for %s', (_label, raw) => {
    expect(parseRealtimeFrame(raw)).toBeNull();
  });
});
