import 'dart:convert';

import 'package:test/test.dart';

import 'support/test_app.dart';

String _forged(Map<String, Object?> header) {
  String part(Object? json) =>
      base64Url.encode(utf8.encode(jsonEncode(json))).replaceAll('=', '');
  return '${part(header)}.${part({'sub': 'x', 'exp': 4102444800})}.c2ln';
}

void main() {
  late TestApp t;
  setUp(() => t = TestApp());
  tearDown(() => t.close());

  const native = {'x-client-type': 'native'};

  group('POST /auth/register', () {
    test(
      'creates the user, returns tokens and sets the refresh cookie',
      () async {
        final r = await t.client.post(
          '/auth/register',
          body: {
            'email': ' Ada@Example.com ',
            'password': 'correct horse battery',
            'displayName': ' Ada ',
          },
        );
        expect(r.status, 201);
        expect(r.map['tokenType'], 'Bearer');
        expect(r.map['expiresIn'], 900);
        expect(r.map.containsKey('refreshToken'), isFalse);
        final user = r.map['user']! as Map<String, Object?>;
        expect(user['email'], 'ada@example.com');
        expect(user['displayName'], 'Ada');
        expect(user['weeklyTargetMinutes'], 2400);
        final cookie = r.headers['set-cookie']!;
        expect(cookie, startsWith('stint_refresh='));
        expect(cookie, contains('HttpOnly'));
        expect(cookie, contains('SameSite=Strict'));
        expect(cookie, contains('Path=/api/v1/auth'));
        expect(cookie, contains('Max-Age=2592000'));
      },
    );

    test(
      'native clients get the refresh token in the body and no cookie',
      () async {
        final r = await t.client.post(
          '/auth/register',
          body: {
            'email': 'n@example.com',
            'password': 'correct horse battery',
            'displayName': 'N',
          },
          headers: native,
        );
        expect(r.status, 201);
        expect(r.map['refreshToken'], isA<String>());
        expect(r.headers.containsKey('set-cookie'), isFalse);
      },
    );

    test('400 with field errors for invalid input', () async {
      final r = await t.client.post(
        '/auth/register',
        body: {'email': 'nope', 'password': 'short', 'displayName': ' '},
      );
      expect(r.status, 400);
      expect(r.code, 'VALIDATION_FAILED');
      final fields = (r.map['errors']! as List)
          .map((e) => (e! as Map)['field'])
          .toSet();
      expect(fields, {'email', 'password', 'displayName'});
    });

    test('400 for missing fields and malformed JSON', () async {
      expect(
        (await t.client.post('/auth/register', body: {})).code,
        'VALIDATION_FAILED',
      );
      final bad = await t.client.send(
        'POST',
        '/auth/register',
        rawBody: '{nope',
      );
      expect(bad.status, 400);
      expect(bad.code, 'VALIDATION_FAILED');
    });

    test('409 EMAIL_TAKEN regardless of case', () async {
      await t.client.register();
      final r = await t.client.post(
        '/auth/register',
        body: {
          'email': 'ADA@example.com',
          'password': 'correct horse battery',
          'displayName': 'Other',
        },
      );
      expect(r.status, 409);
      expect(r.code, 'EMAIL_TAKEN');
    });
  });

  group('POST /auth/login', () {
    test('200 with a working access token', () async {
      await t.client.register();
      final r = await t.client.post(
        '/auth/login',
        body: {'email': 'ADA@example.com', 'password': 'correct horse battery'},
      );
      expect(r.status, 200);
      expect(r.headers['set-cookie'], startsWith('stint_refresh='));
      final me = await t.client.get(
        '/me',
        token: r.map['accessToken']! as String,
      );
      expect(me.status, 200);
      expect(me.map['email'], 'ada@example.com');
    });

    test(
      '401 INVALID_CREDENTIALS for a wrong password and an unknown user',
      () async {
        await t.client.register();
        final wrong = await t.client.post(
          '/auth/login',
          body: {'email': 'ada@example.com', 'password': 'wrong password!!'},
        );
        final unknown = await t.client.post(
          '/auth/login',
          body: {
            'email': 'who@example.com',
            'password': 'correct horse battery',
          },
        );
        for (final r in [wrong, unknown]) {
          expect(r.status, 401);
          expect(r.code, 'INVALID_CREDENTIALS');
        }
        expect(wrong.map['detail'], unknown.map['detail']);
      },
    );

    test('400 when fields are missing', () async {
      final r = await t.client.post(
        '/auth/login',
        body: {'email': 'ada@example.com'},
      );
      expect(r.status, 400);
      expect(r.code, 'VALIDATION_FAILED');
    });
  });

  group('refresh tokens', () {
    test('web: refresh via cookie rotates the token', () async {
      final reg = await t.client.post(
        '/auth/register',
        body: {
          'email': 'w@example.com',
          'password': 'correct horse battery',
          'displayName': 'W',
        },
      );
      String cookieOf(ApiResponse r) =>
          r.headers['set-cookie']!.split(';').first;
      final first = cookieOf(reg);

      final refreshed = await t.client.post(
        '/auth/refresh',
        headers: {'cookie': first},
      );
      expect(refreshed.status, 200);
      expect(cookieOf(refreshed), isNot(first));
      final me = await t.client.get(
        '/me',
        token: refreshed.map['accessToken']! as String,
      );
      expect(me.status, 200);
    });

    test('native: refresh via body, rotated token returned in body', () async {
      final s = await t.client.register(native: true);
      final r = await t.client.post(
        '/auth/refresh',
        body: {'refreshToken': s.refreshToken},
        headers: native,
      );
      expect(r.status, 200);
      expect(r.map['refreshToken'], isNot(s.refreshToken));
      expect(r.headers.containsKey('set-cookie'), isFalse);
    });

    test('reusing a rotated token revokes the whole family', () async {
      final s = await t.client.register(native: true);
      final rotated = await t.client.post(
        '/auth/refresh',
        body: {'refreshToken': s.refreshToken},
        headers: native,
      );
      expect(rotated.status, 200);
      t.clock.advance(const Duration(seconds: 11)); // beyond the grace window

      final reuse = await t.client.post(
        '/auth/refresh',
        body: {'refreshToken': s.refreshToken},
        headers: native,
      );
      expect(reuse.status, 401);

      // The legitimate holder of the newest token is logged out as well.
      final newest = await t.client.post(
        '/auth/refresh',
        body: {'refreshToken': rotated.map['refreshToken']},
        headers: native,
      );
      expect(newest.status, 401);
    });

    test(
      'replaying a just-rotated token inside the grace window is tolerated',
      () async {
        final s = await t.client.register(native: true);
        final first = await t.client.post(
          '/auth/refresh',
          body: {'refreshToken': s.refreshToken},
          headers: native,
        );
        final replay = await t.client.post(
          '/auth/refresh',
          body: {'refreshToken': s.refreshToken},
          headers: native,
        );
        expect(first.status, 200);
        expect(replay.status, 200);
      },
    );

    test('400 for an unreadable body or an invalid refreshToken', () async {
      for (final path in ['/auth/refresh', '/auth/logout']) {
        final malformed = await t.client.send(
          'POST',
          path,
          rawBody: '{nope',
          validate: true,
        );
        expect(malformed.status, 400, reason: path);
        for (final bad in ['', 5, 'x' * 1001]) {
          final r = await t.client.post(path, body: {'refreshToken': bad});
          expect(r.status, 400, reason: '$path $bad');
        }
      }
    });

    test('401 for a missing, unknown or expired refresh token', () async {
      expect((await t.client.post('/auth/refresh')).status, 401);
      expect(
        (await t.client.post(
          '/auth/refresh',
          body: {'refreshToken': 'nope'},
          headers: native,
        )).status,
        401,
      );

      final s = await t.client.register(native: true);
      t.clock.advance(const Duration(days: 31));
      final expired = await t.client.post(
        '/auth/refresh',
        body: {'refreshToken': s.refreshToken},
        headers: native,
      );
      expect(expired.status, 401);
    });

    test(
      'logout revokes the family, clears the cookie and is idempotent',
      () async {
        final reg = await t.client.post(
          '/auth/register',
          body: {
            'email': 'l@example.com',
            'password': 'correct horse battery',
            'displayName': 'L',
          },
        );
        final cookie = reg.headers['set-cookie']!.split(';').first;
        final out = await t.client.post(
          '/auth/logout',
          headers: {'cookie': cookie},
        );
        expect(out.status, 204);
        expect(out.headers['set-cookie'], contains('Max-Age=0'));

        expect(
          (await t.client.post(
            '/auth/refresh',
            headers: {'cookie': cookie},
          )).status,
          401,
        );
        expect(
          (await t.client.post(
            '/auth/logout',
            headers: {'cookie': cookie},
          )).status,
          204,
        );
        expect((await t.client.post('/auth/logout')).status, 204);
      },
    );
  });

  group('access tokens', () {
    test('401 UNAUTHORIZED without or with a bad token', () async {
      for (final r in [
        await t.client.get('/me'),
        await t.client.get('/me', token: 'garbage'),
        await t.client.get('/me', headers: {'authorization': 'Basic abc'}),
      ]) {
        expect(r.status, 401);
        expect(r.code, 'UNAUTHORIZED');
      }
    });

    test('401 TOKEN_EXPIRED after 15 minutes', () async {
      final s = await t.client.register();
      t.clock.advance(const Duration(minutes: 14));
      expect((await s.get('/me')).status, 200);
      t.clock.advance(const Duration(minutes: 2));
      final r = await s.get('/me');
      expect(r.status, 401);
      expect(r.code, 'TOKEN_EXPIRED');
    });
  });

  group('/me', () {
    test('GET returns the profile', () async {
      final s = await t.client.register();
      final r = await s.get('/me');
      expect(r.status, 200);
      expect(r.map['id'], s.userId);
    });

    test('PATCH updates displayName and weekly target', () async {
      final s = await t.client.register();
      final r = await s.patch(
        '/me',
        body: {'displayName': 'Ada L.', 'weeklyTargetMinutes': 1800},
      );
      expect(r.status, 200);
      expect(r.map['displayName'], 'Ada L.');
      expect(r.map['weeklyTargetMinutes'], 1800);
      expect((await s.get('/me')).map['weeklyTargetMinutes'], 1800);
    });

    test('PATCH validates input', () async {
      final s = await t.client.register();
      for (final body in <Object>[
        {},
        {'displayName': ''},
        {'displayName': 'x' * 61},
        {'weeklyTargetMinutes': 10},
        {'weeklyTargetMinutes': -15},
        {'weeklyTargetMinutes': 100000},
      ]) {
        final r = await s.patch('/me', body: body);
        expect(r.status, 400, reason: '$body');
        expect(r.code, 'VALIDATION_FAILED');
      }
    });
  });

  test('forged JWT headers are rejected with 401, never 500', () async {
    for (final header in [
      {'alg': 'none', 'typ': 'JWT'},
      {'alg': 'RS256', 'typ': 'JWT'},
      {'typ': 'JWT'},
      {'alg': 7},
    ]) {
      final r = await t.client.get('/me', token: _forged(header));
      expect(r.status, 401, reason: '$header');
    }
  });
}
