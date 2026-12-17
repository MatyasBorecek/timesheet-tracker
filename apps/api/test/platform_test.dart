import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:stint_api/stint_api.dart';
import 'package:test/test.dart';

import 'support/contract.dart';
import 'support/test_app.dart';

void main() {
  late TestApp t;
  setUp(() => t = TestApp());
  tearDown(() => t.close());

  group('health and errors', () {
    test('GET /health', () async {
      final r = await t.client.get('/health');
      expect(r.status, 200);
      expect(r.map['status'], 'ok');
      expect(r.map['version'], isNotEmpty);
    });

    test('unknown route → 404 problem+json', () async {
      final r = await t.client.send('GET', '/nope', validate: false);
      expect(r.status, 404);
      expect(r.contentType, startsWith('application/problem+json'));
      expect(r.code, 'NOT_FOUND');
    });

    test('malformed JSON → 400 VALIDATION_FAILED', () async {
      final r = await t.client.send(
        'POST',
        '/auth/login',
        rawBody: '{not json',
      );
      expect(r.status, 400);
      expect(r.code, 'VALIDATION_FAILED');
    });

    test('a JSON array body is rejected', () async {
      final r = await t.client.send('POST', '/auth/login', rawBody: '[]');
      expect(r.status, 400);
      expect(r.code, 'VALIDATION_FAILED');
    });

    test('problem responses carry status, title and detail', () async {
      final r = await t.client.get('/me');
      expect(r.status, 401);
      expect(r.map['status'], 401);
      expect(r.map['title'], isNotEmpty);
      expect(r.map['code'], 'UNAUTHORIZED');
    });
  });

  group('CORS', () {
    test('preflight from an allowed origin → 204 with allow headers', () async {
      final r = await t.client.send(
        'OPTIONS',
        '/projects',
        validate: false,
        headers: {
          'origin': 'http://localhost:4200',
          'access-control-request-method': 'POST',
        },
      );
      expect(r.status, 204);
      expect(r.headers['access-control-allow-origin'], 'http://localhost:4200');
      expect(r.headers['access-control-allow-credentials'], 'true');
      expect(r.headers['access-control-allow-methods'], contains('PATCH'));
      expect(
        r.headers['access-control-allow-headers'],
        contains('Authorization'),
      );
    });

    test('simple request echoes an allowed origin only', () async {
      final ok = await t.client.get(
        '/health',
        headers: {'origin': 'http://localhost:4200'},
      );
      expect(
        ok.headers['access-control-allow-origin'],
        'http://localhost:4200',
      );
      expect(ok.headers['vary'], contains('Origin'));

      final evil = await t.client.get(
        '/health',
        headers: {'origin': 'https://evil.example'},
      );
      expect(evil.headers.containsKey('access-control-allow-origin'), isFalse);

      final evilPreflight = await t.client.send(
        'OPTIONS',
        '/projects',
        validate: false,
        headers: {
          'origin': 'https://evil.example',
          'access-control-request-method': 'POST',
        },
      );
      expect(
        evilPreflight.headers.containsKey('access-control-allow-origin'),
        isFalse,
      );
    });

    test('the export filename is readable cross-origin', () async {
      final r = await t.client.get(
        '/health',
        headers: {'origin': 'http://localhost:4200'},
      );
      expect(
        r.headers['access-control-expose-headers'],
        contains('Content-Disposition'),
      );
    });
  });

  group('contract parity', () {
    test('every operation in the contract is routed', () async {
      final missing = <String>[];
      for (final (method, template) in Contract.load().operations) {
        final path = template.replaceAllMapped(
          RegExp(r'\{[^}]+\}'),
          (_) => '00000000-0000-4000-8000-000000000000',
        );
        final r = await t.client.send(method, path, validate: false);
        // An unrouted path hits the router's 404 handler; routed endpoints
        // answer 401/400/200 before any lookup without credentials.
        if (r.status == 404) missing.add('$method $template');
      }
      expect(missing, isEmpty, reason: 'operations without a handler');
    });

    test('the validator rejects a response that violates the contract', () {
      final problems = Contract.load().checkResponse(
        method: 'GET',
        path: '/health',
        status: 200,
        contentType: 'application/json',
        body: '{"status":42}'.codeUnits,
      );
      expect(problems, isNotEmpty);
      final undocumented = Contract.load().checkResponse(
        method: 'GET',
        path: '/health',
        status: 418,
        contentType: 'application/json',
        body: '{}'.codeUnits,
      );
      expect(undocumented, isNotEmpty);
    });
  });

  group('database', () {
    test('foreign keys are enforced and the schema is migrated', () async {
      driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
      final db = StintDatabase.inMemory();
      addTearDown(db.close);
      final fk = await db.customSelect('PRAGMA foreign_keys').getSingle();
      expect(fk.read<int>('foreign_keys'), 1);
      expect(db.schemaVersion, greaterThanOrEqualTo(1));
    });
  });
}
