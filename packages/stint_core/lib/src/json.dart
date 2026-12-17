/// Strict JSON field readers used by the model `fromJson` factories.
///
/// All of them throw [FormatException] naming the offending field, so callers can map
/// the failure onto a validation error without any `dynamic` leaking out.
library;

typedef JsonMap = Map<String, Object?>;

/// Casts a decoded JSON value to an object, or throws [FormatException].
JsonMap asJsonMap(Object? value, [String what = 'value']) {
  if (value is Map<String, Object?>) return value;
  if (value is Map) return value.cast<String, Object?>();
  throw FormatException('$what must be a JSON object');
}

Never _fail(String key, String expected) =>
    throw FormatException('"$key" must be $expected');

extension JsonMapReaders on JsonMap {
  String reqString(String key) {
    final v = this[key];
    return v is String ? v : _fail(key, 'a string');
  }

  String? optString(String key) {
    final v = this[key];
    if (v == null) return null;
    return v is String ? v : _fail(key, 'a string');
  }

  int reqInt(String key) {
    final v = this[key];
    return v is int ? v : _fail(key, 'an integer');
  }

  int? optInt(String key) {
    final v = this[key];
    if (v == null) return null;
    return v is int ? v : _fail(key, 'an integer');
  }

  bool reqBool(String key) {
    final v = this[key];
    return v is bool ? v : _fail(key, 'a boolean');
  }

  DateTime reqDateTime(String key) => _dateTime(key, reqString(key));

  DateTime? optDateTime(String key) {
    final v = optString(key);
    return v == null ? null : _dateTime(key, v);
  }

  List<JsonMap> reqObjectList(String key) {
    final v = this[key];
    if (v is! List) _fail(key, 'an array');
    return [for (final item in v) asJsonMap(item, '"$key" item')];
  }

  JsonMap reqObject(String key) => asJsonMap(this[key], '"$key"');
}

DateTime _dateTime(String key, String text) {
  final parsed = DateTime.tryParse(text);
  if (parsed == null) _fail(key, 'an RFC 3339 date-time');
  return parsed.toUtc();
}

/// RFC 3339 UTC representation used on the wire (`2026-12-17T10:15:00.000Z`).
String formatInstant(DateTime instant) => instant.toUtc().toIso8601String();
