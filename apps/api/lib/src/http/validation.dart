import 'package:stint_core/stint_core.dart';

import '../errors.dart';

/// Collects field errors while reading a JSON request body.
///
/// Usage: call the `read*` methods, then [check] — it throws a single 400
/// with every collected error.
class BodyReader {
  BodyReader(this.json, {this.prefix = ''});

  final JsonMap json;
  final String prefix;
  final List<FieldError> errors = [];

  bool has(String field) => json.containsKey(field);

  void add(String field, String message) =>
      errors.add(FieldError('$prefix$field', message));

  /// Rejects properties the contract does not define.
  void allowOnly(Set<String> allowed) {
    for (final key in json.keys) {
      if (!allowed.contains(key)) add(key, 'is not allowed');
    }
  }

  /// A required string, trimmed when [trim], with length bounds counted in characters.
  String? string(
    String field, {
    required int min,
    required int max,
    bool trim = true,
  }) {
    final value = json[field];
    if (value == null) {
      add(field, 'is required');
      return null;
    }
    return _string(field, value, min: min, max: max, trim: trim);
  }

  /// Optional string: absent → null (no error).
  String? optString(
    String field, {
    required int min,
    required int max,
    bool trim = true,
  }) {
    if (!has(field)) return null;
    final value = json[field];
    if (value == null) {
      add(field, 'must not be null');
      return null;
    }
    return _string(field, value, min: min, max: max, trim: trim);
  }

  /// Optional nullable string: returns `(present, value)`.
  (bool, String?) nullableString(String field, {required int max}) {
    if (!has(field)) return (false, null);
    final value = json[field];
    if (value == null) return (true, null);
    final text = _string(field, value, min: 0, max: max, trim: true);
    // An empty (after trim) string means "no value".
    return (true, (text == null || text.isEmpty) ? null : text);
  }

  int? integer(
    String field, {
    required int min,
    required int max,
    int? multipleOf,
  }) {
    if (!has(field) || json[field] == null) {
      add(field, 'is required');
      return null;
    }
    return _int(field, json[field], min: min, max: max, multipleOf: multipleOf);
  }

  int? optInteger(
    String field, {
    required int min,
    required int max,
    int? multipleOf,
  }) {
    if (!has(field)) return null;
    if (json[field] == null) {
      add(field, 'must not be null');
      return null;
    }
    return _int(field, json[field], min: min, max: max, multipleOf: multipleOf);
  }

  bool? optBool(String field) {
    if (!has(field)) return null;
    final value = json[field];
    if (value is bool) return value;
    add(field, 'must be a boolean');
    return null;
  }

  LocalDate? date(String field) {
    final value = json[field];
    if (value == null) {
      add(field, 'is required');
      return null;
    }
    return _date(field, value);
  }

  LocalDate? optDate(String field) {
    if (!has(field)) return null;
    final value = json[field];
    if (value == null) {
      add(field, 'must not be null');
      return null;
    }
    return _date(field, value);
  }

  String? uuid(String field) {
    final value = json[field];
    if (value == null) {
      add(field, 'is required');
      return null;
    }
    return _uuid(field, value);
  }

  String? optUuid(String field) {
    if (!has(field)) return null;
    final value = json[field];
    if (value == null) {
      add(field, 'must not be null');
      return null;
    }
    return _uuid(field, value);
  }

  /// Throws if any error was collected.
  void check() {
    if (errors.isNotEmpty) {
      throw ApiException.validation(List.unmodifiable(errors));
    }
  }

  String? _string(
    String field,
    Object value, {
    required int min,
    required int max,
    required bool trim,
  }) {
    if (value is! String) {
      add(field, 'must be a string');
      return null;
    }
    final text = trim ? value.trim() : value;
    final length = text.runes.length;
    if (length < min) {
      add(
        field,
        min == 1 ? 'must not be empty' : 'must be at least $min characters',
      );
      return null;
    }
    if (length > max) {
      add(field, 'must be at most $max characters');
      return null;
    }
    return text;
  }

  int? _int(
    String field,
    Object? value, {
    required int min,
    required int max,
    int? multipleOf,
  }) {
    if (value is! int) {
      add(field, 'must be an integer');
      return null;
    }
    if (value < min || value > max) {
      add(field, 'must be between $min and $max');
      return null;
    }
    if (multipleOf != null && value % multipleOf != 0) {
      add(field, 'must be a multiple of $multipleOf');
      return null;
    }
    return value;
  }

  LocalDate? _date(String field, Object value) {
    final parsed = value is String ? LocalDate.tryParse(value) : null;
    if (parsed == null) add(field, 'must be a date in YYYY-MM-DD format');
    return parsed;
  }

  String? _uuid(String field, Object value) {
    if (value is String && isUuid(value)) return value.toLowerCase();
    add(field, 'must be a UUID');
    return null;
  }
}

final _uuidPattern = RegExp(
  r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
);

bool isUuid(String value) => _uuidPattern.hasMatch(value);

/// Parses a `YYYY-MM-DD` query parameter, adding errors to [errors].
LocalDate? queryDate(
  Map<String, String> query,
  String name,
  List<FieldError> errors,
) {
  final raw = query[name];
  if (raw == null) {
    errors.add(FieldError(name, 'is required'));
    return null;
  }
  final parsed = LocalDate.tryParse(raw);
  if (parsed == null) {
    errors.add(FieldError(name, 'must be a date in YYYY-MM-DD format'));
  }
  return parsed;
}

/// Parses an optional UUID query parameter.
String? queryUuid(
  Map<String, String> query,
  String name,
  List<FieldError> errors,
) {
  final raw = query[name];
  if (raw == null) return null;
  if (!isUuid(raw)) {
    errors.add(FieldError(name, 'must be a UUID'));
    return null;
  }
  return raw.toLowerCase();
}

/// Parses an optional boolean query parameter (`true`/`false`).
bool? queryBool(
  Map<String, String> query,
  String name,
  List<FieldError> errors,
) {
  final raw = query[name];
  if (raw == null) return null;
  if (raw == 'true') return true;
  if (raw == 'false') return false;
  errors.add(FieldError(name, 'must be true or false'));
  return null;
}

/// A path id; anything that is not a UUID cannot exist, so it is a 404.
String pathId(String raw) {
  if (!isUuid(raw)) throw ApiException.notFound();
  return raw.toLowerCase();
}
