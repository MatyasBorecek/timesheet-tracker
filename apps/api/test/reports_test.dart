import 'dart:typed_data';

import 'package:test/test.dart';

import 'support/test_app.dart';

void main() {
  late TestApp t;
  late Session s;
  late String alpha;
  late String beta;
  setUp(() async {
    t = TestApp();
    s = await t.client.register();
    alpha = (await s.project('Alpha', clientName: 'ACME'))['id']! as String;
    beta = (await s.project('Beta, "special"'))['id']! as String;
  });
  tearDown(() => t.close());

  group('GET /reports/week', () {
    test('7 days, totals per day/project, sorted by minutes', () async {
      await s.entry(alpha, '2026-03-02', 540, 60);
      await s.entry(alpha, '2026-03-04', 540, 30);
      await s.entry(beta, '2026-03-04', 600, 45);
      await s.entry(beta, '2026-03-08', 600, 15);
      await s.entry(alpha, '2026-03-01', 540, 15); // before the week
      await s.entry(alpha, '2026-03-09', 540, 15); // after the week

      final r = await s.get('/reports/week?weekStart=2026-03-02');
      expect(r.status, 200);
      expect(r.map['weekStart'], '2026-03-02');
      expect(r.map['weekEnd'], '2026-03-08');
      expect(r.map['totalMinutes'], 150);
      expect(r.map['targetMinutes'], 2400);

      final days = (r.map['days']! as List).cast<Map<String, Object?>>();
      expect(days.map((d) => d['date']), [
        '2026-03-02',
        '2026-03-03',
        '2026-03-04',
        '2026-03-05',
        '2026-03-06',
        '2026-03-07',
        '2026-03-08',
      ]);
      expect(days.map((d) => d['totalMinutes']), [60, 0, 75, 0, 0, 0, 15]);
      expect(days[1]['byProject'], isEmpty);
      final wednesday = (days[2]['byProject']! as List)
          .cast<Map<String, Object?>>();
      expect(wednesday.map((p) => (p['projectId'], p['minutes'])), [
        (beta, 45),
        (alpha, 30),
      ]);

      final byProject = (r.map['byProject']! as List)
          .cast<Map<String, Object?>>();
      expect(byProject.map((p) => (p['projectId'], p['minutes'])), [
        (alpha, 90),
        (beta, 60),
      ]);
    });

    test('an empty week is all zeros; target follows the profile', () async {
      await s.patch('/me', body: {'weeklyTargetMinutes': 1800});
      final r = await s.get('/reports/week?weekStart=2026-03-02');
      expect(r.map['totalMinutes'], 0);
      expect(r.map['targetMinutes'], 1800);
      expect(r.map['byProject'], isEmpty);
      expect((r.map['days']! as List), hasLength(7));
    });

    test('only counts my own entries', () async {
      await s.entry(alpha, '2026-03-02', 540, 60);
      final bob = await t.client.register(email: 'bob@example.com');
      final r = await bob.get('/reports/week?weekStart=2026-03-02');
      expect(r.map['totalMinutes'], 0);
    });

    test('400 for a missing or invalid weekStart', () async {
      for (final q in ['', '?weekStart=soon', '?weekStart=2026-13-01']) {
        final r = await s.get('/reports/week$q');
        expect(r.status, 400, reason: q);
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test('401 without a token', () async {
      expect(
        (await t.client.get('/reports/week?weekStart=2026-03-02')).status,
        401,
      );
    });
  });

  group('GET /reports/export', () {
    const range = 'from=2026-03-02&to=2026-03-08';

    test('CSV: BOM, CRLF, header, quoting and download headers', () async {
      await s.entry(alpha, '2026-03-02', 540, 90, note: 'plain');
      await s.entry(
        beta,
        '2026-03-03',
        1425,
        15,
        note: 'multi\nline, "quoted"',
      );
      await s.entry(alpha, '2026-03-04', 0, 60, note: '=HYPERLINK("x")');

      final r = await s.get('/reports/export?$range&format=csv');
      expect(r.status, 200);
      expect(r.contentType, startsWith('text/csv'));
      expect(
        r.headers['content-disposition'],
        'attachment; filename="stint-2026-03-02_2026-03-08.csv"',
      );
      expect(r.bytes.sublist(0, 3), Uint8List.fromList([0xEF, 0xBB, 0xBF]));

      final text = r.text; // utf8.decode already drops the BOM
      expect(text, endsWith('\r\n'));
      final lines = text.split('\r\n');
      expect(lines[0], 'date,start,end,durationMinutes,project,client,note');
      expect(lines[1], '2026-03-02,09:00,10:30,90,Alpha,ACME,plain');
      expect(
        text,
        contains(
          '2026-03-03,23:45,24:00,15,"Beta, ""special""",,"multi\nline, ""quoted"""\r\n',
        ),
      );
      expect(
        text,
        contains(
          '2026-03-04,00:00,01:00,60,Alpha,ACME,"\'=HYPERLINK(""x"")"\r\n',
        ),
      );
    });

    test('CSV: header only for an empty range', () async {
      final r = await s.get('/reports/export?$range&format=csv');
      expect(r.status, 200);
      expect(r.text, 'date,start,end,durationMinutes,project,client,note\r\n');
    });

    test('JSON: entries, projects used and generatedAt', () async {
      await s.entry(alpha, '2026-03-02', 540, 60);
      await s.entry(beta, '2026-03-03', 540, 30);
      final r = await s.get('/reports/export?$range&format=json');
      expect(r.status, 200);
      expect(r.contentType, startsWith('application/json'));
      expect(
        r.headers['content-disposition'],
        contains('stint-2026-03-02_2026-03-08.json'),
      );
      expect(r.map['from'], '2026-03-02');
      expect(r.map['to'], '2026-03-08');
      expect((r.map['entries']! as List), hasLength(2));
      expect((r.map['projects']! as List), hasLength(2));
      expect(
        DateTime.parse(
          r.map['generatedAt']! as String,
        ).isAtSameMomentAs(t.clock()),
        isTrue,
      );
    });

    test('projectId filters entries (and projects)', () async {
      await s.entry(alpha, '2026-03-02', 540, 60);
      await s.entry(beta, '2026-03-03', 540, 30);
      final r = await s.get(
        '/reports/export?$range&format=json&projectId=$beta',
      );
      expect((r.map['entries']! as List), hasLength(1));
      expect(((r.map['projects']! as List).single as Map)['id'], beta);
    });

    test('only exports my own data', () async {
      await s.entry(alpha, '2026-03-02', 540, 60);
      final bob = await t.client.register(email: 'bob@example.com');
      final r = await bob.get('/reports/export?$range&format=json');
      expect(r.map['entries'], isEmpty);
      expect(r.map['projects'], isEmpty);
    });

    test('400 for a bad format, missing dates and from > to', () async {
      for (final q in [
        '$range&format=xml',
        'format=csv',
        'from=2026-03-08&to=2026-03-02&format=csv',
        '$range&format=csv&projectId=nope',
      ]) {
        final r = await s.get('/reports/export?$q');
        expect(r.status, 400, reason: q);
        expect(r.code, 'VALIDATION_FAILED');
      }
    });

    test('RANGE_TOO_LARGE above 366 days; exactly 366 is fine', () async {
      expect(
        (await s.get(
          '/reports/export?from=2026-01-01&to=2027-01-01&format=csv',
        )).status,
        200,
      );
      final r = await s.get(
        '/reports/export?from=2026-01-01&to=2027-01-02&format=csv',
      );
      expect(r.status, 400);
      expect(r.code, 'RANGE_TOO_LARGE');
    });

    test('401 without a token', () async {
      expect(
        (await t.client.get('/reports/export?$range&format=csv')).status,
        401,
      );
    });
  });
}
