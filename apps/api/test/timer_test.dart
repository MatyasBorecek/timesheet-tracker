import 'package:test/test.dart';

import 'support/test_app.dart';

const _unknownId = '00000000-0000-4000-8000-000000000000';

void main() {
  late TestApp t;
  late Session s;
  late String projectId;
  setUp(() async {
    t = TestApp(
      config: testConfig().copyWith(accessTokenTtl: const Duration(days: 2)),
    );
    s = await t.client.register();
    projectId = (await s.project('Alpha'))['id']! as String;
  });
  tearDown(() => t.close());

  Map<String, Object?> startBody({
    String? project,
    String? note,
    int offset = 0,
  }) => {
    'projectId': project ?? projectId,
    'utcOffsetMinutes': offset,
    'note': ?note,
  };

  Future<List<Map<String, Object?>>> entriesOn(String from, String to) async {
    final r = await s.get('/entries?from=$from&to=$to');
    return [for (final e in r.list) e! as Map<String, Object?>];
  }

  group('GET /timer', () {
    test('is idle for a new user', () async {
      final r = await s.get('/timer');
      expect(r.status, 200);
      expect(r.map['running'], false);
    });

    test('shows the running timer with serverTime', () async {
      await s.post('/timer/start', body: startBody(note: 'work', offset: 60));
      t.clock.advance(const Duration(minutes: 5));
      final r = await s.get('/timer');
      expect(r.map['running'], true);
      expect(r.map['projectId'], projectId);
      expect(r.map['note'], 'work');
      expect(r.map['utcOffsetMinutes'], 60);
      final started = DateTime.parse(r.map['startedAt']! as String);
      final server = DateTime.parse(r.map['serverTime']! as String);
      expect(server.difference(started), const Duration(minutes: 5));
    });

    test('is per user', () async {
      await s.post('/timer/start', body: startBody());
      final bob = await t.client.register(email: 'bob@example.com');
      expect((await bob.get('/timer')).map['running'], false);
    });
  });

  group('POST /timer/start', () {
    test('201 starts the timer at the server clock', () async {
      final r = await s.post('/timer/start', body: startBody(note: 'x'));
      expect(r.status, 201);
      expect(r.map['running'], true);
      expect(
        DateTime.parse(
          r.map['startedAt']! as String,
        ).isAtSameMomentAs(t.clock()),
        isTrue,
      );
    });

    test('note defaults to an empty string', () async {
      final r = await s.post('/timer/start', body: startBody());
      expect(r.map['note'], '');
    });

    test('409 TIMER_ALREADY_RUNNING', () async {
      await s.post('/timer/start', body: startBody());
      final r = await s.post('/timer/start', body: startBody());
      expect(r.status, 409);
      expect(r.code, 'TIMER_ALREADY_RUNNING');
    });

    test('400 for invalid bodies', () async {
      for (final b in <Object>[
        {'projectId': projectId},
        {'utcOffsetMinutes': 0},
        {'projectId': 'nope', 'utcOffsetMinutes': 0},
        {'projectId': projectId, 'utcOffsetMinutes': 841},
        {'projectId': projectId, 'utcOffsetMinutes': -841},
        {'projectId': projectId, 'utcOffsetMinutes': 0, 'note': 'x' * 501},
      ]) {
        final r = await s.post('/timer/start', body: b);
        expect(r.status, 400, reason: '$b');
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test('404 for an unknown or foreign project', () async {
      final bob = await t.client.register(email: 'bob@example.com');
      final bobProject = (await bob.project('Mine'))['id']! as String;
      for (final p in [_unknownId, bobProject]) {
        final r = await s.post('/timer/start', body: startBody(project: p));
        expect(r.status, 404);
        expect(r.code, 'NOT_FOUND');
      }
    });

    test('409 PROJECT_ARCHIVED', () async {
      await s.patch('/projects/$projectId', body: {'archived': true});
      final r = await s.post('/timer/start', body: startBody());
      expect(r.status, 409);
      expect(r.code, 'PROJECT_ARCHIVED');
    });
  });

  group('PATCH /timer', () {
    test('changes note and project while running', () async {
      final other = (await s.project('Beta'))['id']! as String;
      await s.post('/timer/start', body: startBody(note: 'a'));
      final r = await s.patch(
        '/timer',
        body: {'note': 'b', 'projectId': other},
      );
      expect(r.status, 200);
      expect(r.map['note'], 'b');
      expect(r.map['projectId'], other);
      expect((await s.get('/timer')).map['note'], 'b');
    });

    test('409 TIMER_NOT_RUNNING when idle', () async {
      final r = await s.patch('/timer', body: {'note': 'b'});
      expect(r.status, 409);
      expect(r.code, 'TIMER_NOT_RUNNING');
    });

    test(
      '400 for an empty body; 404 for a foreign project; 409 for an archived one',
      () async {
        await s.post('/timer/start', body: startBody());
        expect((await s.patch('/timer', body: {})).status, 400);

        final bob = await t.client.register(email: 'bob@example.com');
        final bobProject = (await bob.project('Mine'))['id']! as String;
        expect(
          (await s.patch('/timer', body: {'projectId': bobProject})).status,
          404,
        );

        final archived = (await s.project('Old'))['id']! as String;
        await s.patch('/projects/$archived', body: {'archived': true});
        final r = await s.patch('/timer', body: {'projectId': archived});
        expect(r.status, 409);
        expect(r.code, 'PROJECT_ARCHIVED');
      },
    );
  });

  group('DELETE /timer', () {
    test('discards without booking, and is idempotent', () async {
      await s.post('/timer/start', body: startBody());
      t.clock.advance(const Duration(hours: 1));
      final r = await s.delete('/timer');
      expect(r.status, 200);
      expect(r.map['running'], false);
      expect((await s.delete('/timer')).status, 200);
      expect(await entriesOn('2026-03-04', '2026-03-05'), isEmpty);
      expect((await s.get('/timer')).map['running'], false);
    });
  });

  group('POST /timer/stop', () {
    test('books the elapsed time as a timer entry', () async {
      await s.post('/timer/start', body: startBody(note: 'deep work'));
      t.clock.advance(const Duration(hours: 1));
      final r = await s.post('/timer/stop');
      expect(r.status, 200);
      expect((r.map['timer']! as Map<String, Object?>)['running'], false);
      final booked = (r.map['entries']! as List).cast<Map<String, Object?>>();
      expect(booked, hasLength(1));
      expect(booked.single['source'], 'timer');
      expect(booked.single['projectId'], projectId);
      expect(booked.single['note'], 'deep work');
      expect(booked.single['date'], '2026-03-04');
      expect(booked.single['startMinute'], 600);
      expect(booked.single['durationMinutes'], 60);

      expect((await s.get('/timer')).map['running'], false);
      expect(await entriesOn('2026-03-04', '2026-03-04'), booked);
    });

    test('uses the local day from utcOffsetMinutes', () async {
      await s.post('/timer/start', body: startBody(offset: 120)); // 12:00 local
      t.clock.advance(const Duration(minutes: 30));
      final booked = ((await s.post('/timer/stop')).map['entries']! as List)
          .cast<Map<String, Object?>>();
      expect(booked.single['startMinute'], 720);
      expect(booked.single['durationMinutes'], 30);
    });

    test(
      'rounds the duration to the nearest 15 minutes, at least 15',
      () async {
        Future<int> bookedFor(Duration elapsed) async {
          await s.post('/timer/start', body: startBody());
          t.clock.advance(elapsed);
          final r = await s.post('/timer/stop');
          final booked = (r.map['entries']! as List)
              .cast<Map<String, Object?>>();
          final minutes = booked.fold<int>(
            0,
            (a, e) => a + (e['durationMinutes']! as int),
          );
          for (final e in booked) {
            await s.delete('/entries/${e['id']}');
          }
          t.clock.set(DateTime.utc(2026, 3, 4, 10));
          return minutes;
        }

        expect(await bookedFor(const Duration(minutes: 1)), 15);
        expect(await bookedFor(const Duration(minutes: 37)), 30);
        expect(await bookedFor(const Duration(minutes: 38)), 45);
        expect(await bookedFor(const Duration(hours: 2)), 120);
      },
    );

    test('skips slots that are already booked', () async {
      await s.entry(projectId, '2026-03-04', 600, 30);
      await s.post('/timer/start', body: startBody());
      t.clock.advance(const Duration(hours: 1));
      final booked = ((await s.post('/timer/stop')).map['entries']! as List)
          .cast<Map<String, Object?>>();
      expect(booked, hasLength(1));
      expect(booked.single['startMinute'], 630);
      expect(booked.single['durationMinutes'], 30);
    });

    test('books nothing when every slot is taken', () async {
      await s.entry(projectId, '2026-03-04', 600, 60);
      await s.post('/timer/start', body: startBody());
      t.clock.advance(const Duration(hours: 1));
      final r = await s.post('/timer/stop');
      expect(r.status, 200);
      expect(r.map['entries'], isEmpty);
      expect((await s.get('/timer')).map['running'], false);
    });

    test('splits at local midnight', () async {
      t.clock.set(DateTime.utc(2026, 3, 4, 23, 30));
      await s.post('/timer/start', body: startBody());
      t.clock.advance(const Duration(hours: 1));
      final booked = ((await s.post('/timer/stop')).map['entries']! as List)
          .cast<Map<String, Object?>>();
      expect(
        booked.map(
          (e) => '${e['date']} ${e['startMinute']}+${e['durationMinutes']}',
        ),
        ['2026-03-04 1410+30', '2026-03-05 0+30'],
      );
    });

    test('409 TIMER_NOT_RUNNING when idle', () async {
      final r = await s.post('/timer/stop');
      expect(r.status, 409);
      expect(r.code, 'TIMER_NOT_RUNNING');
    });

    test(
      'a booked slot blocks a manual entry (overlap) and the timer can start again',
      () async {
        await s.post('/timer/start', body: startBody());
        t.clock.advance(const Duration(hours: 1));
        await s.post('/timer/stop');
        final overlap = await s.post(
          '/entries',
          body: {
            'projectId': projectId,
            'date': '2026-03-04',
            'startMinute': 600,
            'durationMinutes': 15,
          },
        );
        expect(overlap.code, 'ENTRY_OVERLAP');
        expect((await s.post('/timer/start', body: startBody())).status, 201);
      },
    );
  });
}
