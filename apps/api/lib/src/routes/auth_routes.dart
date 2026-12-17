import 'package:shelf/shelf.dart';
import 'package:shelf_router/shelf_router.dart';
import 'package:stint_core/stint_core.dart';

import '../config.dart';
import '../http/auth.dart';
import '../http/body.dart';
import '../http/responses.dart';
import '../http/validation.dart';
import '../services/auth_service.dart';

const apiPrefix = '/api/v1';
const refreshCookieName = 'stint_refresh';
const _cookiePath = '$apiPrefix/auth';

class AuthRoutes {
  AuthRoutes({
    required AuthService auth,
    required UserService users,
    required RequestAuthenticator authenticator,
    required AppConfig config,
  }) : _auth = auth,
       _users = users,
       _authn = authenticator,
       _config = config;

  final AuthService _auth;
  final UserService _users;
  final RequestAuthenticator _authn;
  final AppConfig _config;

  void register(Router r) {
    r.post('$apiPrefix/auth/register', _register);
    r.post('$apiPrefix/auth/login', _login);
    r.post('$apiPrefix/auth/refresh', _refresh);
    r.post('$apiPrefix/auth/logout', _logout);
    r.get('$apiPrefix/me', _getMe);
    r.patch('$apiPrefix/me', _updateMe);
  }

  Future<Response> _register(Request request) async {
    final body = BodyReader(await readJsonObject(request));
    final email = body.string('email', min: 1, max: 1000, trim: false);
    final password = body.string('password', min: 0, max: 100000, trim: false);
    final displayName = body.string(
      'displayName',
      min: 0,
      max: 100000,
      trim: false,
    );
    body.check();
    final result = await _auth.register(
      email: email!,
      password: password!,
      displayName: displayName!,
    );
    return _authResponse(request, 201, result);
  }

  Future<Response> _login(Request request) async {
    final body = BodyReader(await readJsonObject(request));
    final email = body.string('email', min: 1, max: 1000, trim: false);
    final password = body.string('password', min: 1, max: 100000, trim: false);
    body.check();
    final result = await _auth.login(email: email!, password: password!);
    return _authResponse(request, 200, result);
  }

  Future<Response> _refresh(Request request) async {
    final json = await readJsonObject(request, optional: true);
    final body = BodyReader(json);
    final fromBody = body.optString(
      'refreshToken',
      min: 1,
      max: 1000,
      trim: false,
    );
    body.check();
    final result = await _auth.refresh(fromBody ?? _cookieToken(request));
    return _authResponse(request, 200, result);
  }

  Future<Response> _logout(Request request) async {
    final json = await readJsonObject(request, optional: true);
    final body = BodyReader(json);
    final fromBody = body.optString(
      'refreshToken',
      min: 1,
      max: 1000,
      trim: false,
    );
    body.check();
    await _auth.logout(fromBody ?? _cookieToken(request));
    return noContent(headers: {'set-cookie': _cookie('', maxAge: 0)});
  }

  Future<Response> _getMe(Request request) async =>
      ok((await _users.get(_authn.userId(request))).toJson());

  Future<Response> _updateMe(Request request) async {
    final userId = _authn.userId(request);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({'displayName', 'weeklyTargetMinutes'});
    final displayName = body.optString('displayName', min: 1, max: 60);
    final target = body.optInteger(
      'weeklyTargetMinutes',
      min: 0,
      max: 10080,
      multipleOf: 15,
    );
    if (!body.has('displayName') &&
        !body.has('weeklyTargetMinutes') &&
        body.errors.isEmpty) {
      body.add('body', 'must contain at least one property');
    }
    body.check();
    final user = await _users.update(
      userId,
      displayName: displayName,
      weeklyTargetMinutes: target,
    );
    return ok(user.toJson());
  }

  Response _authResponse(Request request, int status, AuthResult result) {
    final native = request.headers['x-client-type']?.toLowerCase() == 'native';
    final response = AuthResponse(
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      refreshToken: native ? result.refreshToken : null,
      user: result.user,
    );
    return jsonResponse(
      status,
      response.toJson(),
      headers: native
          ? const {}
          : {
              'set-cookie': _cookie(
                result.refreshToken,
                maxAge: _config.refreshTokenTtl.inSeconds,
              ),
            },
    );
  }

  String _cookie(String value, {required int maxAge}) =>
      '$refreshCookieName=$value; HttpOnly; SameSite=Strict; Path=$_cookiePath; Max-Age=$maxAge'
      '${_config.cookieSecure ? '; Secure' : ''}';

  static String? _cookieToken(Request request) {
    final header = request.headers['cookie'];
    if (header == null) return null;
    for (final part in header.split(';')) {
      final index = part.indexOf('=');
      if (index < 0) continue;
      if (part.substring(0, index).trim() == refreshCookieName) {
        final value = part.substring(index + 1).trim();
        return value.isEmpty ? null : value;
      }
    }
    return null;
  }
}
