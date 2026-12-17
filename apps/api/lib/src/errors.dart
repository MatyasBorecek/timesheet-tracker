import 'package:stint_core/stint_core.dart';

/// An error that maps 1:1 to an RFC 7807 problem response.
class ApiException implements Exception {
  const ApiException(
    this.status,
    this.code,
    this.title, {
    this.detail,
    this.errors,
    this.headers = const {},
  });

  /// 400 with field-level details.
  factory ApiException.validation(List<FieldError> errors, {String? detail}) =>
      ApiException(
        400,
        ErrorCode.validationFailed,
        'Validation failed',
        detail: detail ?? 'One or more fields are invalid.',
        errors: errors,
      );

  factory ApiException.rangeTooLarge(String detail) => ApiException(
    400,
    ErrorCode.rangeTooLarge,
    'Range too large',
    detail: detail,
  );

  factory ApiException.unauthorized([String? detail]) => ApiException(
    401,
    ErrorCode.unauthorized,
    'Authentication required',
    detail: detail,
    headers: const {'www-authenticate': 'Bearer'},
  );

  factory ApiException.tokenExpired() => const ApiException(
    401,
    ErrorCode.tokenExpired,
    'Token expired',
    detail: 'The access token has expired; refresh it and retry.',
    headers: {'www-authenticate': 'Bearer error="invalid_token"'},
  );

  factory ApiException.invalidCredentials() => const ApiException(
    401,
    ErrorCode.invalidCredentials,
    'Invalid credentials',
    detail: 'Email or password is incorrect.',
  );

  factory ApiException.notFound([String what = 'Resource']) => ApiException(
    404,
    ErrorCode.notFound,
    'Not found',
    detail: '$what was not found.',
  );

  factory ApiException.conflict(
    ErrorCode code,
    String title, [
    String? detail,
  ]) => ApiException(409, code, title, detail: detail);

  final int status;
  final ErrorCode code;
  final String title;
  final String? detail;
  final List<FieldError>? errors;
  final Map<String, String> headers;

  @override
  String toString() => 'ApiException($status ${code.value}: $title)';
}
