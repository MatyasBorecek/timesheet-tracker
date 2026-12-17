import 'dart:convert';

import 'package:stint_core/stint_core.dart';
import 'package:test/test.dart';

final _created = DateTime.utc(2026, 12, 17, 8, 30, 15, 123);

User _user() => User(
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'Ada',
  weeklyTargetMinutes: 2400,
  createdAt: _created,
);

Project _project({String? clientName}) => Project(
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Apollo',
  color: '#FF6B1A',
  clientName: clientName,
  archived: false,
  createdAt: _created,
);

TimeEntry _entry() => TimeEntry(
  id: '33333333-3333-4333-8333-333333333333',
  projectId: '22222222-2222-4222-8222-222222222222',
  date: LocalDate(2026, 12, 17),
  startMinute: 540,
  durationMinutes: 60,
  note: 'standup',
  source: EntrySource.timer,
  createdAt: _created,
  updatedAt: _created,
);

/// JSON round trip through real encoding, compared structurally.
void expectRoundTrip<T>(
  T value,
  JsonMap Function(T) toJson,
  T Function(JsonMap) fromJson,
) {
  final first = toJson(value);
  final decoded = asJsonMap(jsonDecode(jsonEncode(first)));
  expect(decoded, first);
  expect(toJson(fromJson(decoded)), first);
}

void main() {
  test(
    'User',
    () => expectRoundTrip(_user(), (v) => v.toJson(), User.fromJson),
  );

  group('Project', () {
    test('round trip with client', () {
      expectRoundTrip(
        _project(clientName: 'ACME'),
        (v) => v.toJson(),
        Project.fromJson,
      );
    });
    test('clientName null is serialised explicitly (nullable in contract)', () {
      final json = _project().toJson();
      expect(json.containsKey('clientName'), isTrue);
      expect(json['clientName'], isNull);
      expectRoundTrip(_project(), (v) => v.toJson(), Project.fromJson);
    });
  });

  group('TimeEntry', () {
    test(
      'round trip',
      () => expectRoundTrip(_entry(), (v) => v.toJson(), TimeEntry.fromJson),
    );
    test('endMinute', () => expect(_entry().endMinute, 600));
    test('instants are RFC 3339 UTC', () {
      expect(_entry().toJson()['createdAt'], '2026-12-17T08:30:15.123Z');
    });
    test('rejects unknown source', () {
      final json = _entry().toJson()..['source'] = 'magic';
      expect(() => TimeEntry.fromJson(json), throwsFormatException);
    });
    test('rejects non-integer minutes', () {
      final json = _entry().toJson()..['startMinute'] = 540.5;
      expect(() => TimeEntry.fromJson(json), throwsFormatException);
    });
    test('rejects a bad date', () {
      final json = _entry().toJson()..['date'] = '2026-02-30';
      expect(() => TimeEntry.fromJson(json), throwsFormatException);
    });
  });

  group('TimerState', () {
    test('idle has only `running`', () {
      expect(const TimerState.idle().toJson(), {'running': false});
      expect(TimerState.fromJson({'running': false}).running, isFalse);
    });
    test('running round trip', () {
      final state = TimerState(
        running: true,
        projectId: _project().id,
        note: 'x',
        startedAt: _created,
        utcOffsetMinutes: 60,
        serverTime: _created.add(const Duration(minutes: 5)),
      );
      expectRoundTrip(state, (v) => v.toJson(), TimerState.fromJson);
    });
  });

  test('StopTimerResponse', () {
    expectRoundTrip(
      StopTimerResponse(timer: const TimerState.idle(), entries: [_entry()]),
      (v) => v.toJson(),
      StopTimerResponse.fromJson,
    );
  });

  test('WeekSummary', () {
    final day = DaySummary(
      date: LocalDate(2026, 12, 14),
      totalMinutes: 60,
      byProject: [ProjectMinutes(projectId: _project().id, minutes: 60)],
    );
    final week = WeekSummary(
      weekStart: LocalDate(2026, 12, 14),
      weekEnd: LocalDate(2026, 12, 20),
      totalMinutes: 60,
      targetMinutes: 2400,
      days: [day],
      byProject: day.byProject,
    );
    expectRoundTrip(week, (v) => v.toJson(), WeekSummary.fromJson);
  });

  test('ExportJson', () {
    expectRoundTrip(
      ExportJson(
        from: LocalDate(2026, 12, 1),
        to: LocalDate(2026, 12, 31),
        generatedAt: _created,
        entries: [_entry()],
        projects: [_project()],
      ),
      (v) => v.toJson(),
      ExportJson.fromJson,
    );
  });

  group('AuthResponse', () {
    test('web response has no refreshToken', () {
      final json = AuthResponse(
        accessToken: 'a.b.c',
        expiresIn: 900,
        user: _user(),
      ).toJson();
      expect(json.containsKey('refreshToken'), isFalse);
      expect(json['tokenType'], 'Bearer');
      expect(AuthResponse.fromJson(json).refreshToken, isNull);
    });
    test('native response carries refreshToken', () {
      final json = AuthResponse(
        accessToken: 'a.b.c',
        expiresIn: 900,
        refreshToken: 'r',
        user: _user(),
      ).toJson();
      expectRoundTrip(
        AuthResponse.fromJson(json),
        (v) => v.toJson(),
        AuthResponse.fromJson,
      );
    });
  });

  group('Problem', () {
    test('round trip with field errors', () {
      const problem = Problem(
        type: 'https://stint.dev/problems/validation-failed',
        title: 'Validation failed',
        status: 400,
        code: ErrorCode.validationFailed,
        detail: 'bad',
        errors: [FieldError('startMinute', 'must be a multiple of 15')],
      );
      expectRoundTrip(problem, (v) => v.toJson(), Problem.fromJson);
    });
    test('unknown code is rejected', () {
      expect(
        () => Problem.fromJson({
          'type': 't',
          'title': 'x',
          'status': 400,
          'code': 'WAT',
        }),
        throwsFormatException,
      );
    });
  });

  group('ErrorCode', () {
    test('wire values are unique SCREAMING_SNAKE', () {
      final values = ErrorCode.values.map((c) => c.value).toList();
      expect(values.toSet(), hasLength(values.length));
      for (final v in values) {
        expect(v, matches(RegExp(r'^[A-Z]+(_[A-Z]+)*$')));
        expect(ErrorCode.tryParse(v)!.value, v);
      }
      expect(ErrorCode.tryParse('nope'), isNull);
    });
  });

  group('RealtimeEvent', () {
    final at = _created;
    final events = <RealtimeEvent>[
      RealtimeEvent.authOk(at),
      RealtimeEvent.pong(at),
      RealtimeEvent.timerUpdated(at, const TimerState.idle()),
      RealtimeEvent.entryCreated(at, _entry()),
      RealtimeEvent.entryUpdated(at, _entry()),
      RealtimeEvent.entryDeleted(at, _entry().id),
      RealtimeEvent.projectUpserted(at, _project()),
      RealtimeEvent.projectDeleted(at, _project().id),
    ];
    for (final event in events) {
      test(event.type.value, () {
        expectRoundTrip(event, (v) => v.toJson(), RealtimeEvent.fromJson);
      });
    }
    test('sets only the payload matching the type', () {
      final json = RealtimeEvent.entryDeleted(at, 'abc').toJson();
      expect(json.keys.toSet(), {'type', 'sentAt', 'id'});
      expect(RealtimeEvent.authOk(at).toJson().keys.toSet(), {
        'type',
        'sentAt',
      });
    });
    test('unknown type rejected', () {
      expect(
        () => RealtimeEvent.fromJson({
          'type': 'x',
          'sentAt': at.toIso8601String(),
        }),
        throwsFormatException,
      );
    });
  });

  test('asJsonMap rejects non-objects', () {
    expect(() => asJsonMap([1]), throwsFormatException);
    expect(() => asJsonMap(null), throwsFormatException);
  });
}
