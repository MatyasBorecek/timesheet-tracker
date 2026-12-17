import 'dart:async';
import 'dart:convert';

import 'package:shelf/shelf.dart';
import 'package:stint_core/stint_core.dart';

import '../errors.dart';

const maxBodyBytes = 1024 * 1024;

/// Reads the request body as a JSON object.
///
/// Throws a 400 for oversized, malformed or non-object bodies. When
/// [optional] is true an empty body yields an empty object.
Future<JsonMap> readJsonObject(Request request, {bool optional = false}) async {
  final declared = request.contentLength;
  if (declared != null && declared > maxBodyBytes) throw _tooLarge();

  final bytes = <int>[];
  await for (final chunk in request.read()) {
    bytes.addAll(chunk);
    if (bytes.length > maxBodyBytes) throw _tooLarge();
  }
  if (bytes.isEmpty ||
      bytes.every((b) => b == 0x20 || b == 0x0A || b == 0x0D || b == 0x09)) {
    if (optional) return <String, Object?>{};
    throw ApiException.validation(
      const [],
      detail: 'A JSON request body is required.',
    );
  }

  final Object? decoded;
  try {
    decoded = jsonDecode(utf8.decode(bytes));
  } on FormatException {
    throw ApiException.validation(
      const [],
      detail: 'The request body is not valid JSON.',
    );
  }
  if (decoded is! Map<String, Object?>) {
    throw ApiException.validation(
      const [],
      detail: 'The request body must be a JSON object.',
    );
  }
  return decoded;
}

ApiException _tooLarge() => ApiException.validation(
  const [],
  detail: 'The request body exceeds the $maxBodyBytes byte limit.',
);
