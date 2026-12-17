import 'package:logging/logging.dart';
import 'package:shelf/shelf.dart';
import 'package:stint_core/stint_core.dart';

import '../errors.dart';
import 'responses.dart';

final _log = Logger('http');

/// Logs one line per request: method, path, status, duration.
Middleware requestLogging() {
  return (inner) => (request) async {
    final watch = Stopwatch()..start();
    try {
      final response = await inner(request);
      _log.info(
        '${request.method} /${request.url.path} → ${response.statusCode} '
        '(${watch.elapsedMilliseconds} ms)',
      );
      return response;
    } on HijackException {
      _log.info(
        '${request.method} /${request.url.path} → hijacked (${watch.elapsedMilliseconds} ms)',
      );
      rethrow;
    }
  };
}

/// Turns [ApiException]s and unexpected errors into problem+json responses.
Middleware errorHandling() {
  return (inner) => (request) async {
    try {
      return await inner(request);
    } on HijackException {
      rethrow; // WebSocket upgrade: not an error.
    } on ApiException catch (e) {
      return problemResponse(e);
    } catch (e, stack) {
      _log.severe(
        'Unhandled error on ${request.method} /${request.url.path}',
        e,
        stack,
      );
      return problemResponse(
        const ApiException(
          500,
          ErrorCode.internal,
          'Internal server error',
          detail: 'An unexpected error occurred.',
        ),
      );
    }
  };
}

/// CORS for the configured [allowedOrigins] (credentials allowed, preflight → 204).
Middleware cors(Set<String> allowedOrigins) {
  const allowedMethods = 'GET, POST, PATCH, DELETE, OPTIONS';
  const allowedHeaders = 'Authorization, Content-Type, X-Client-Type';
  return (inner) => (request) async {
    final origin = request.headers['origin'];
    final allowed = origin != null && allowedOrigins.contains(origin);
    final Map<String, Object> headers = allowed
        ? {
            'access-control-allow-origin': origin,
            'access-control-allow-credentials': 'true',
            'access-control-expose-headers': 'Content-Disposition',
            'vary': 'Origin',
          }
        : const {'vary': 'Origin'};

    if (request.method == 'OPTIONS' &&
        request.headers.containsKey('access-control-request-method')) {
      return Response(
        204,
        headers: {
          ...headers,
          if (allowed) ...{
            'access-control-allow-methods': allowedMethods,
            'access-control-allow-headers': allowedHeaders,
            'access-control-max-age': '600',
          },
        },
      );
    }
    final response = await inner(request);
    return response.change(headers: headers);
  };
}
