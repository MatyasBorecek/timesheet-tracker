import 'package:test/test.dart';

import 'support/test_app.dart';

const _unknownId = '00000000-0000-4000-8000-000000000000';

void main() {
  late TestApp t;
  late Session s;
  setUp(() async {
    t = TestApp();
    s = await t.client.register();
  });
  tearDown(() => t.close());

  group('POST /projects', () {
    test('201 creates a project', () async {
      final r = await s.post(
        '/projects',
        body: {'name': '  Website  ', 'color': '#aabbcc', 'clientName': 'ACME'},
      );
      expect(r.status, 201);
      expect(r.map['name'], 'Website');
      expect(r.map['color'], '#aabbcc');
      expect(r.map['clientName'], 'ACME');
      expect(r.map['archived'], false);
    });

    test('clientName is optional and may be null', () async {
      final a = await s.post(
        '/projects',
        body: {'name': 'A', 'color': '#000000'},
      );
      final b = await s.post(
        '/projects',
        body: {'name': 'B', 'color': '#000000', 'clientName': null},
      );
      expect(a.status, 201);
      expect(b.status, 201);
      expect(b.map['clientName'], isNull);
    });

    test('400 for invalid name, color and clientName', () async {
      for (final body in <Object>[
        {'color': '#000000'},
        {'name': 'A'},
        {'name': ' ', 'color': '#000000'},
        {'name': 'x' * 81, 'color': '#000000'},
        {'name': 'A', 'color': 'red'},
        {'name': 'A', 'color': '#12345'},
        {'name': 'A', 'color': '#000000', 'clientName': 'x' * 81},
      ]) {
        final r = await s.post('/projects', body: body);
        expect(r.status, 400, reason: '$body');
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test(
      '409 PROJECT_NAME_TAKEN (case-insensitive); other users may reuse the name',
      () async {
        await s.project('Website');
        final dup = await s.post(
          '/projects',
          body: {'name': 'WEBSITE', 'color': '#000000'},
        );
        expect(dup.status, 409);
        expect(dup.code, 'PROJECT_NAME_TAKEN');

        final other = await t.client.register(email: 'bob@example.com');
        final r = await other.post(
          '/projects',
          body: {'name': 'Website', 'color': '#000000'},
        );
        expect(r.status, 201);
      },
    );

    test('401 without a token', () async {
      final r = await t.client.post(
        '/projects',
        body: {'name': 'A', 'color': '#000000'},
      );
      expect(r.status, 401);
    });
  });

  group('GET /projects', () {
    test('lists only my projects, hides archived ones unless asked', () async {
      final a = await s.project('Alpha');
      await s.project('Beta');
      await s.patch('/projects/${a['id']}', body: {'archived': true});
      final other = await t.client.register(email: 'bob@example.com');
      await other.project('Gamma');

      Set<Object?> names(ApiResponse r) =>
          r.list.map((p) => (p! as Map<String, Object?>)['name']).toSet();
      expect(names(await s.get('/projects')), {'Beta'});
      expect(names(await s.get('/projects?includeArchived=true')), {
        'Alpha',
        'Beta',
      });
      expect(names(await s.get('/projects?includeArchived=false')), {'Beta'});
    });

    test('400 for a non-boolean includeArchived', () async {
      final r = await s.get('/projects?includeArchived=maybe');
      expect(r.status, 400);
      expect(r.code, 'VALIDATION_FAILED');
    });
  });

  group('PATCH /projects/{id}', () {
    test('updates name, color, clientName and archived', () async {
      final p = await s.project('Alpha', clientName: 'ACME');
      final r = await s.patch(
        '/projects/${p['id']}',
        body: {
          'name': 'Alpha 2',
          'color': '#112233',
          'clientName': null,
          'archived': true,
        },
      );
      expect(r.status, 200);
      expect(r.map['name'], 'Alpha 2');
      expect(r.map['color'], '#112233');
      expect(r.map['clientName'], isNull);
      expect(r.map['archived'], true);
    });

    test('keeps clientName when it is not sent', () async {
      final p = await s.project('Alpha', clientName: 'ACME');
      final r = await s.patch(
        '/projects/${p['id']}',
        body: {'name': 'Alpha 2'},
      );
      expect(r.map['clientName'], 'ACME');
    });

    test('renaming to its own name in another case is fine', () async {
      final p = await s.project('Alpha');
      final r = await s.patch('/projects/${p['id']}', body: {'name': 'ALPHA'});
      expect(r.status, 200);
    });

    test('409 PROJECT_NAME_TAKEN when renaming onto another project', () async {
      await s.project('Alpha');
      final b = await s.project('Beta');
      final r = await s.patch('/projects/${b['id']}', body: {'name': 'alpha'});
      expect(r.status, 409);
      expect(r.code, 'PROJECT_NAME_TAKEN');
    });

    test('400 for an empty body or bad values', () async {
      final p = await s.project('Alpha');
      for (final body in <Object>[
        {},
        {'name': ''},
        {'color': 'x'},
        {'archived': 'yes'},
      ]) {
        final r = await s.patch('/projects/${p['id']}', body: body);
        expect(r.status, 400, reason: '$body');
      }
    });

    test('404 for unknown, malformed and foreign ids', () async {
      final p = await s.project('Alpha');
      final other = await t.client.register(email: 'bob@example.com');
      for (final r in [
        await s.patch('/projects/$_unknownId', body: {'name': 'x'}),
        await s.patch('/projects/not-a-uuid', body: {'name': 'x'}),
        await other.patch('/projects/${p['id']}', body: {'name': 'x'}),
      ]) {
        expect(r.status, 404);
        expect(r.code, 'NOT_FOUND');
      }
    });
  });

  group('DELETE /projects/{id}', () {
    test('204 deletes an unused project', () async {
      final p = await s.project('Alpha');
      expect((await s.delete('/projects/${p['id']}')).status, 204);
      expect((await s.get('/projects?includeArchived=true')).list, isEmpty);
    });

    test('409 PROJECT_HAS_ENTRIES when entries exist', () async {
      final p = await s.project('Alpha');
      await s.entry(p['id']! as String, '2026-03-04', 540, 60);
      final r = await s.delete('/projects/${p['id']}');
      expect(r.status, 409);
      expect(r.code, 'PROJECT_HAS_ENTRIES');
    });

    test('404 for unknown and foreign projects', () async {
      final p = await s.project('Alpha');
      final other = await t.client.register(email: 'bob@example.com');
      expect((await other.delete('/projects/${p['id']}')).status, 404);
      expect((await s.delete('/projects/$_unknownId')).code, 'NOT_FOUND');
      expect((await s.get('/projects')).list, hasLength(1));
    });
  });
}
