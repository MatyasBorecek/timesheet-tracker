import 'package:shelf/shelf.dart';

import '../errors.dart';
import '../services/token_service.dart';

/// Extracts and verifies the Bearer access token of a request.
class RequestAuthenticator {
  const RequestAuthenticator(this._tokens);

  final TokenService _tokens;

  /// The authenticated user id, or throws 401.
  String userId(Request request) {
    final header = request.headers['authorization'];
    if (header == null) {
      throw ApiException.unauthorized('Missing Authorization header.');
    }
    final match = RegExp(
      r'^Bearer\s+(\S+)$',
      caseSensitive: false,
    ).firstMatch(header.trim());
    if (match == null) {
      throw ApiException.unauthorized('Expected a Bearer token.');
    }
    return _tokens.verify(match.group(1)!);
  }
}
