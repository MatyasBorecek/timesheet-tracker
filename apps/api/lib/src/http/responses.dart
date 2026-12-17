import 'dart:convert';

import 'package:shelf/shelf.dart';
import 'package:stint_core/stint_core.dart';

import '../errors.dart';

const _json = 'application/json';
const _problemJson = 'application/problem+json';

/// A JSON response; the body is encoded as UTF-8 bytes (no charset parameter).
Response jsonResponse(
  int status,
  Object? body, {
  Map<String, Object> headers = const {},
}) {
  return Response(
    status,
    body: utf8.encode(jsonEncode(body)),
    headers: {'content-type': _json, 'cache-control': 'no-store', ...headers},
  );
}

Response ok(Object? body) => jsonResponse(200, body);

Response created(Object? body) => jsonResponse(201, body);

Response noContent({Map<String, Object> headers = const {}}) =>
    Response(204, headers: {'cache-control': 'no-store', ...headers});

/// Renders an [ApiException] as an RFC 7807 problem response.
Response problemResponse(ApiException e) {
  final problem = Problem(
    type: problemType(e.code),
    title: e.title,
    status: e.status,
    code: e.code,
    detail: e.detail,
    errors: e.errors,
  );
  return Response(
    e.status,
    body: utf8.encode(jsonEncode(problem.toJson())),
    headers: {
      'content-type': _problemJson,
      'cache-control': 'no-store',
      ...e.headers,
    },
  );
}

/// `ENTRY_OVERLAP` → `https://stint.dev/problems/entry-overlap`.
String problemType(ErrorCode code) =>
    'https://stint.dev/problems/${code.value.toLowerCase().replaceAll('_', '-')}';
