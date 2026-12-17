import 'package:test/test.dart';

import 'support/test_app.dart';

const _unknownId = '00000000-0000-4000-8000-000000000000';

void main() {
  late TestApp t;
  late Session s;
  late String projectId;
  setUp(() async {
    t = TestApp();
    s = await t.client.register();
    projectId = (await s.project('Alpha'))['id']! as String;
  });
  tearDown(() => t.close());

  Map<String, Object?> body({
    String? project,
    String date = '2026-03-04',
    int start = 540,
    int duration = 60,
    String? note,
  }) => {
    'projectId': project ?? projectId,
    'date': date,
    'startMinute': start,
    'durationMinutes': duration,
    'note': ?note,
  };

  group('POST /entries', () {
    test('201 creates a manual entry', () async {
      final r = await s.post('/entries', body: body(note: ' keep spaces '));
      expect(r.status, 201);
      expect(r.map['projectId'], projectId);
      expect(r.map['date'], '2026-03-04');
      expect(r.map['startMinute'], 540);
      expect(r.map['durationMinutes'], 60);
      expect(r.map['note'], ' keep spaces ');
      expect(r.map['source'], 'manual');
    });

    test('note defaults to an empty string', () async {
      final r = await s.post('/entries', body: body());
      expect(r.map['note'], '');
    });

    test('allows the first slot, the last slot and a full day', () async {
      expect(
        (await s.post('/entries', body: body(start: 0, duration: 15))).status,
        201,
      );
      expect(
        (await s.post(
          '/entries',
          body: body(start: 1425, duration: 15),
        )).status,
        201,
      );
      expect(
        (await s.post(
          '/entries',
          body: body(date: '2026-03-05', start: 0, duration: 1440),
        )).status,
        201,
      );
    });

    test('400 for off-grid, out-of-range and overflowing slots', () async {
      for (final b in <Map<String, Object?>>[
        body(start: 10),
        body(start: -15),
        body(start: 1440),
        body(duration: 10),
        body(duration: 0),
        body(duration: 1455),
        body(start: 1425, duration: 30), // crosses midnight
        body(date: '2026-02-30'),
        body(date: 'tomorrow'),
        body(note: 'x' * 501),
        {'date': '2026-03-04'},
      ]) {
        final r = await s.post('/entries', body: b);
        expect(r.status, 400, reason: '$b');
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test(
      '409 ENTRY_OVERLAP for overlapping slots; touching slots are fine',
      () async {
        await s.entry(projectId, '2026-03-04', 540, 60);
        for (final (start, duration) in [
          (540, 15),
          (495, 60),
          (570, 60),
          (480, 180),
        ]) {
          final r = await s.post(
            '/entries',
            body: body(start: start, duration: duration),
          );
          expect(r.status, 409, reason: '$start/$duration');
          expect(r.code, 'ENTRY_OVERLAP');
        }
        expect(
          (await s.post(
            '/entries',
            body: body(start: 600, duration: 15),
          )).status,
          201,
        );
        expect(
          (await s.post(
            '/entries',
            body: body(start: 525, duration: 15),
          )).status,
          201,
        );
        expect(
          (await s.post('/entries', body: body(date: '2026-03-05'))).status,
          201,
        );
      },
    );

    test('overlap is checked across projects, but not across users', () async {
      final other = (await s.project('Beta'))['id']! as String;
      await s.entry(projectId, '2026-03-04', 540, 60);
      expect(
        (await s.post('/entries', body: body(project: other))).code,
        'ENTRY_OVERLAP',
      );

      final bob = await t.client.register(email: 'bob@example.com');
      final bobProject = (await bob.project('Mine'))['id']! as String;
      expect(
        (await bob.post('/entries', body: body(project: bobProject))).status,
        201,
      );
    });

    test('404 for an unknown or foreign project', () async {
      final bob = await t.client.register(email: 'bob@example.com');
      for (final r in [
        await bob.post('/entries', body: body()),
        await s.post('/entries', body: body(project: _unknownId)),
      ]) {
        expect(r.status, 404);
        expect(r.code, 'NOT_FOUND');
      }
    });

    test('409 PROJECT_ARCHIVED for an archived project', () async {
      await s.patch('/projects/$projectId', body: {'archived': true});
      final r = await s.post('/entries', body: body());
      expect(r.status, 409);
      expect(r.code, 'PROJECT_ARCHIVED');
    });
  });

  group('GET /entries', () {
    test(
      'returns my entries in the inclusive range, ordered by date and start',
      () async {
        await s.entry(projectId, '2026-03-05', 600, 30);
        await s.entry(projectId, '2026-03-04', 600, 30);
        await s.entry(projectId, '2026-03-04', 540, 30);
        await s.entry(projectId, '2026-03-06', 540, 30);
        final r = await s.get('/entries?from=2026-03-04&to=2026-03-05');
        expect(r.status, 200);
        expect(
          r.list.map((e) {
            final m = e! as Map<String, Object?>;
            return '${m['date']} ${m['startMinute']}';
          }),
          ['2026-03-04 540', '2026-03-04 600', '2026-03-05 600'],
        );
      },
    );

    test(
      'filters by projectId; a foreign project id yields an empty list',
      () async {
        final other = (await s.project('Beta'))['id']! as String;
        await s.entry(projectId, '2026-03-04', 540, 30);
        await s.entry(other, '2026-03-04', 600, 30);
        final filtered = await s.get(
          '/entries?from=2026-03-04&to=2026-03-04&projectId=$other',
        );
        expect(filtered.list, hasLength(1));
        final bob = await t.client.register(email: 'bob@example.com');
        final foreign = await bob.get(
          '/entries?from=2026-03-04&to=2026-03-04&projectId=$other',
        );
        expect(foreign.status, 200);
        expect(foreign.list, isEmpty);
      },
    );

    test('never returns other users entries', () async {
      await s.entry(projectId, '2026-03-04', 540, 30);
      final bob = await t.client.register(email: 'bob@example.com');
      expect(
        (await bob.get('/entries?from=2026-03-01&to=2026-03-31')).list,
        isEmpty,
      );
    });

    test('400 for missing/invalid dates and from > to', () async {
      for (final q in [
        '',
        '?from=2026-03-04',
        '?from=x&to=2026-03-04',
        '?from=2026-03-05&to=2026-03-04',
        '?from=2026-03-04&to=2026-03-05&projectId=nope',
      ]) {
        final r = await s.get('/entries$q');
        expect(r.status, 400, reason: q);
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test('RANGE_TOO_LARGE above 93 days; exactly 93 days is fine', () async {
      expect(
        (await s.get('/entries?from=2026-01-01&to=2026-04-03')).status,
        200,
      );
      final r = await s.get('/entries?from=2026-01-01&to=2026-04-04');
      expect(r.status, 400);
      expect(r.code, 'RANGE_TOO_LARGE');
    });
  });

  group('PATCH /entries/{id}', () {
    test('updates every field and bumps updatedAt', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60, note: 'a');
      t.clock.advance(const Duration(minutes: 5));
      final other = (await s.project('Beta'))['id']! as String;
      final r = await s.patch(
        '/entries/${e['id']}',
        body: {
          'projectId': other,
          'date': '2026-03-05',
          'startMinute': 600,
          'durationMinutes': 30,
          'note': 'b',
        },
      );
      expect(r.status, 200);
      expect(r.map['projectId'], other);
      expect(r.map['date'], '2026-03-05');
      expect(r.map['startMinute'], 600);
      expect(r.map['durationMinutes'], 30);
      expect(r.map['note'], 'b');
      expect(r.map['createdAt'], e['createdAt']);
      expect(r.map['updatedAt'], isNot(e['updatedAt']));
    });

    test('a partial patch keeps the other fields', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60, note: 'a');
      final r = await s.patch('/entries/${e['id']}', body: {'note': ''});
      expect(r.map['note'], '');
      expect(r.map['startMinute'], 540);
    });

    test('may grow within its own slot (overlap ignores itself)', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60);
      final r = await s.patch(
        '/entries/${e['id']}',
        body: {'durationMinutes': 90},
      );
      expect(r.status, 200);
    });

    test('409 ENTRY_OVERLAP when growing into a neighbour', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60);
      await s.entry(projectId, '2026-03-04', 600, 60);
      final r = await s.patch(
        '/entries/${e['id']}',
        body: {'durationMinutes': 90},
      );
      expect(r.status, 409);
      expect(r.code, 'ENTRY_OVERLAP');
    });

    test(
      '400 when the merged slot leaves the day, or for bad fields / empty body',
      () async {
        final e = await s.entry(projectId, '2026-03-04', 540, 60);
        for (final b in <Object>[
          {'startMinute': 1425},
          {'durationMinutes': 1000},
          {'startMinute': 7},
          {},
          {'note': 'x' * 501},
        ]) {
          final r = await s.patch('/entries/${e['id']}', body: b);
          expect(r.status, 400, reason: '$b');
          expect(r.code, 'VALIDATION_FAILED');
        }
      },
    );

    test(
      '409 PROJECT_ARCHIVED when moving to an archived project; other edits still work',
      () async {
        final e = await s.entry(projectId, '2026-03-04', 540, 60);
        final archived = (await s.project('Old'))['id']! as String;
        await s.patch('/projects/$archived', body: {'archived': true});
        final r = await s.patch(
          '/entries/${e['id']}',
          body: {'projectId': archived},
        );
        expect(r.status, 409);
        expect(r.code, 'PROJECT_ARCHIVED');

        await s.patch('/projects/$projectId', body: {'archived': true});
        final ok = await s.patch(
          '/entries/${e['id']}',
          body: {'note': 'still editable'},
        );
        expect(ok.status, 200);
      },
    );

    test(
      '404 for unknown, malformed and foreign entries and for a foreign target project',
      () async {
        final e = await s.entry(projectId, '2026-03-04', 540, 60);
        final bob = await t.client.register(email: 'bob@example.com');
        final bobProject = (await bob.project('Mine'))['id']! as String;
        for (final r in [
          await s.patch('/entries/$_unknownId', body: {'note': 'x'}),
          await s.patch('/entries/zzz', body: {'note': 'x'}),
          await bob.patch('/entries/${e['id']}', body: {'note': 'x'}),
          await s.patch('/entries/${e['id']}', body: {'projectId': bobProject}),
        ]) {
          expect(r.status, 404);
          expect(r.code, 'NOT_FOUND');
        }
      },
    );
  });

  group('DELETE /entries/{id}', () {
    test('204 deletes; the entry is gone and the slot is free again', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60);
      expect((await s.delete('/entries/${e['id']}')).status, 204);
      expect((await s.delete('/entries/${e['id']}')).status, 404);
      expect(
        (await s.get('/entries?from=2026-03-04&to=2026-03-04')).list,
        isEmpty,
      );
      expect((await s.post('/entries', body: body())).status, 201);
    });

    test('404 for foreign entries', () async {
      final e = await s.entry(projectId, '2026-03-04', 540, 60);
      final bob = await t.client.register(email: 'bob@example.com');
      expect((await bob.delete('/entries/${e['id']}')).status, 404);
      expect(
        (await s.get('/entries?from=2026-03-04&to=2026-03-04')).list,
        hasLength(1),
      );
    });
  });
}
