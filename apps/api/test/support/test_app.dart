import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:shelf/shelf.dart';
import 'package:stint_api/stint_api.dart';
import 'package:test/test.dart';

import 'contract.dart';

/// A clock the test advances explicitly.
class FakeClock {
  FakeClock([DateTime? start])
    : _now = start ?? DateTime.utc(2026, 3, 4, 10); // Wednesday

  DateTime _now;

  DateTime call() => _now;

  void advance(Duration by) => _now = _now.add(by);

  void set(DateTime to) => _now = to;
}

AppConfig testConfig({
  Duration wsAuthTimeout = const Duration(seconds: 5),
  Duration wsIdleTimeout = const Duration(seconds: 60),
}) => AppConfig(
  jwtSecret: 'test-secret-test-secret-test-secret-123456',
  passwordIterations: 1000,
  wsAuthTimeout: wsAuthTimeout,
  wsIdleTimeout: wsIdleTimeout,
);

/// A fresh app on an in-memory database with a controllable clock.
class TestApp {
  TestApp({AppConfig? config, FakeClock? clock})
    : clock = clock ?? FakeClock(),
      config = config ?? testConfig() {
    app = StintApp.create(
      config: this.config,
      db: StintDatabase.inMemory(),
      clock: this.clock.call,
    );
    client = TestClient(app.handler);
  }

  final FakeClock clock;
  final AppConfig config;
  late final StintApp app;
  late final TestClient client;

  Future<void> close() => app.close();
}

class ApiResponse {
  ApiResponse(this.status, this.headers, this.bytes);

  final int status;
  final Map<String, String> headers;
  final Uint8List bytes;

  String get text => utf8.decode(bytes);

  Object? get json => jsonDecode(text);

  Map<String, Object?> get map => json! as Map<String, Object?>;

  List<Object?> get list => json! as List<Object?>;

  String? get contentType => headers['content-type'];

  /// RFC 7807 `code`.
  String? get code =>
      contentType?.startsWith('application/problem+json') == true
      ? map['code'] as String?
      : null;
}

/// Calls the [Handler] in-process and validates every response against the contract.
class TestClient {
  TestClient(this._handler);

  final Handler _handler;
  static const _prefix = '/api/v1';

  Future<ApiResponse> send(
    String method,
    String path, {
    Object? body,
    String? rawBody,
    String? token,
    Map<String, String> headers = const {},
    bool validate = true,
  }) async {
    final uri = Uri.parse('http://localhost$_prefix$path');
    final requestHeaders = <String, String>{
      if (body != null || rawBody != null) 'content-type': 'application/json',
      if (token != null) 'authorization': 'Bearer $token',
      ...headers,
    };
    final response = await _handler(
      Request(
        method,
        uri,
        headers: requestHeaders,
        body: rawBody ?? (body == null ? '' : jsonEncode(body)),
      ),
    );
    final bytes = Uint8List.fromList(
      await response.read().expand((c) => c).toList(),
    );
    final result = ApiResponse(response.statusCode, {
      for (final e in response.headers.entries) e.key.toLowerCase(): e.value,
    }, bytes);
    if (validate) {
      final problems = Contract.load().checkResponse(
        method: method,
        path: Uri.parse(path).path,
        status: result.status,
        contentType: result.contentType,
        body: bytes,
      );
      expect(
        problems,
        isEmpty,
        reason: '$method $path → ${result.status}\n${result.text}',
      );
    }
    return result;
  }

  Future<ApiResponse> get(
    String path, {
    String? token,
    Map<String, String> headers = const {},
  }) => send('GET', path, token: token, headers: headers);

  Future<ApiResponse> post(
    String path, {
    Object? body,
    String? token,
    Map<String, String> headers = const {},
  }) => send('POST', path, body: body, token: token, headers: headers);

  Future<ApiResponse> patch(String path, {Object? body, String? token}) =>
      send('PATCH', path, body: body, token: token);

  Future<ApiResponse> delete(String path, {String? token}) =>
      send('DELETE', path, token: token);
}

/// A registered user with a valid access token.
class Session {
  Session(
    this.client,
    this.token,
    this.userId,
    this.email, [
    this.refreshToken,
  ]);

  final TestClient client;
  String token;
  final String userId;
  final String email;
  String? refreshToken;

  Future<ApiResponse> get(String path) => client.get(path, token: token);

  Future<ApiResponse> post(String path, {Object? body}) =>
      client.post(path, body: body, token: token);

  Future<ApiResponse> patch(String path, {Object? body}) =>
      client.patch(path, body: body, token: token);

  Future<ApiResponse> delete(String path) => client.delete(path, token: token);

  /// Creates a project and returns its JSON.
  Future<Map<String, Object?>> project(
    String name, {
    String color = '#3366FF',
    String? clientName,
  }) async {
    final response = await post(
      '/projects',
      body: {'name': name, 'color': color, 'clientName': ?clientName},
    );
    expect(response.status, 201, reason: response.text);
    return response.map;
  }

  /// Creates an entry and returns its JSON.
  Future<Map<String, Object?>> entry(
    String projectId,
    String date,
    int startMinute,
    int durationMinutes, {
    String note = '',
  }) async {
    final response = await post(
      '/entries',
      body: {
        'projectId': projectId,
        'date': date,
        'startMinute': startMinute,
        'durationMinutes': durationMinutes,
        'note': note,
      },
    );
    expect(response.status, 201, reason: response.text);
    return response.map;
  }
}

extension RegisterUser on TestClient {
  Future<Session> register({
    String email = 'ada@example.com',
    String password = 'correct horse battery',
    String name = 'Ada',
    bool native = false,
  }) async {
    final response = await post(
      '/auth/register',
      body: {'email': email, 'password': password, 'displayName': name},
      headers: native ? {'x-client-type': 'native'} : const {},
    );
    expect(response.status, 201, reason: response.text);
    final user = response.map['user']! as Map<String, Object?>;
    return Session(
      this,
      response.map['accessToken']! as String,
      user['id']! as String,
      email,
      response.map['refreshToken'] as String?,
    );
  }
}
