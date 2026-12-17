import 'dart:convert';
import 'dart:io';

import 'package:yaml/yaml.dart';

/// Validates HTTP responses against `contract/openapi.yaml`.
///
/// Supports the OpenAPI 3.0 subset the contract uses: `$ref`, `type`,
/// `nullable`, `enum`, `format` (uuid/date/date-time/email), `pattern`,
/// `minimum`/`maximum`/`multipleOf`, `minLength`/`maxLength`, `minItems`/
/// `maxItems`, `minProperties`, `required`, `properties`, `items`. Properties
/// that the schema does not declare are reported as errors, so the server can
/// never leak undocumented fields.
class Contract {
  Contract._(this._doc);

  final Map<String, Object?> _doc;

  static Contract? _cached;

  static Contract load() => _cached ??= Contract._(
    _toPlain(loadYaml(_find().readAsStringSync())) as Map<String, Object?>,
  );

  static File _find() {
    var dir = Directory.current;
    for (var i = 0; i < 6; i++) {
      final file = File('${dir.path}/contract/openapi.yaml');
      if (file.existsSync()) return file;
      dir = dir.parent;
    }
    throw StateError(
      'contract/openapi.yaml not found above ${Directory.current.path}',
    );
  }

  static Object? _toPlain(Object? node) {
    if (node is YamlMap) {
      return {for (final e in node.entries) e.key as String: _toPlain(e.value)};
    }
    if (node is YamlList) return [for (final e in node) _toPlain(e)];
    return node;
  }

  Map<String, Object?> get _paths => _doc['paths']! as Map<String, Object?>;

  /// Every `(METHOD, path template)` the contract defines, e.g. `('GET', '/projects')`.
  List<(String, String)> get operations => [
    for (final entry in _paths.entries)
      for (final method in (entry.value! as Map<String, Object?>).keys)
        if (const {'get', 'post', 'put', 'patch', 'delete'}.contains(method))
          (method.toUpperCase(), entry.key),
  ];

  /// Finds the path template that matches [path] (relative to the server URL).
  String? matchPath(String path) {
    for (final template in _paths.keys) {
      final pattern = RegExp(
        '^${template.replaceAllMapped(RegExp(r'\{[^}]+\}'), (_) => '[^/]+')}\$',
      );
      if (pattern.hasMatch(path)) return template;
    }
    return null;
  }

  /// Returns the list of violations of the documented response; empty when valid.
  List<String> checkResponse({
    required String method,
    required String path,
    required int status,
    required String? contentType,
    required List<int> body,
  }) {
    final template = matchPath(path);
    if (template == null) return ['$method $path is not in the contract'];
    final operation =
        (_paths[template]! as Map<String, Object?>)[method.toLowerCase()];
    if (operation == null) return ['$method $template is not in the contract'];
    final responses =
        (operation as Map<String, Object?>)['responses']!
            as Map<String, Object?>;
    final raw = responses['$status'];
    if (raw == null) {
      return [
        '$method $template: status $status is not documented (documented: ${responses.keys.join(', ')})',
      ];
    }
    final response = _resolve(raw) as Map<String, Object?>;
    final content = response['content'] as Map<String, Object?>?;
    if (content == null || content.isEmpty) {
      return body.isEmpty
          ? const []
          : [
              '$method $template $status: documented without a body but got ${body.length} bytes',
            ];
    }
    final mediaType = (contentType ?? '').split(';').first.trim().toLowerCase();
    final media = content[mediaType];
    if (media == null) {
      return [
        '$method $template $status: content-type "$mediaType" not documented (documented: ${content.keys.join(', ')})',
      ];
    }
    final schema = (media as Map<String, Object?>)['schema'];
    if (schema == null) return const [];
    if (!mediaType.contains('json')) {
      return const []; // text/csv etc.: shape is checked by dedicated tests
    }
    final Object? decoded;
    try {
      decoded = jsonDecode(utf8.decode(body));
    } on FormatException catch (e) {
      return ['$method $template $status: body is not JSON ($e)'];
    }
    final errors = <String>[];
    validate(schema, decoded, r'$', errors);
    return errors;
  }

  /// Validates [value] against a schema node (resolving `$ref`s).
  void validate(Object? schema, Object? value, String at, List<String> errors) {
    final s = _resolve(schema) as Map<String, Object?>;
    if (value == null) {
      if (s['nullable'] != true) errors.add('$at: null is not allowed');
      return;
    }
    final type = s['type'] as String?;
    switch (type) {
      case 'object':
        if (value is! Map<String, Object?>) {
          return errors.add('$at: expected object, got ${value.runtimeType}');
        }
        _object(s, value, at, errors);
      case 'array':
        if (value is! List<Object?>) {
          return errors.add('$at: expected array, got ${value.runtimeType}');
        }
        final min = s['minItems'] as int?;
        final max = s['maxItems'] as int?;
        if (min != null && value.length < min) {
          errors.add('$at: fewer than $min items');
        }
        if (max != null && value.length > max) {
          errors.add('$at: more than $max items');
        }
        for (var i = 0; i < value.length; i++) {
          validate(s['items'], value[i], '$at[$i]', errors);
        }
      case 'string':
        if (value is! String) {
          return errors.add('$at: expected string, got ${value.runtimeType}');
        }
        _string(s, value, at, errors);
      case 'integer':
        if (value is! int) {
          return errors.add(
            '$at: expected integer, got ${value.runtimeType} ($value)',
          );
        }
        _number(s, value, at, errors);
      case 'number':
        if (value is! num) {
          return errors.add('$at: expected number, got ${value.runtimeType}');
        }
        _number(s, value, at, errors);
      case 'boolean':
        if (value is! bool) {
          errors.add('$at: expected boolean, got ${value.runtimeType}');
        }
      default:
        break;
    }
    final allowed = s['enum'] as List<Object?>?;
    if (allowed != null && !allowed.contains(value)) {
      errors.add('$at: "$value" is not one of $allowed');
    }
  }

  void _object(
    Map<String, Object?> s,
    Map<String, Object?> value,
    String at,
    List<String> errors,
  ) {
    final properties = (s['properties'] as Map<String, Object?>?) ?? const {};
    for (final name in (s['required'] as List<Object?>?) ?? const []) {
      if (!value.containsKey(name)) {
        errors.add('$at: missing required property "$name"');
      }
    }
    final minProperties = s['minProperties'] as int?;
    if (minProperties != null && value.length < minProperties) {
      errors.add('$at: fewer than $minProperties properties');
    }
    for (final entry in value.entries) {
      final propertySchema = properties[entry.key];
      if (propertySchema == null) {
        errors.add('$at: undeclared property "${entry.key}"');
      } else {
        validate(propertySchema, entry.value, '$at.${entry.key}', errors);
      }
    }
  }

  static final _uuid = RegExp(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  );
  static final _date = RegExp(r'^\d{4}-\d{2}-\d{2}$');
  static final _dateTime = RegExp(
    r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$',
  );
  static final _email = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

  void _string(
    Map<String, Object?> s,
    String value,
    String at,
    List<String> errors,
  ) {
    final length = value.runes.length;
    final min = s['minLength'] as int?;
    final max = s['maxLength'] as int?;
    if (min != null && length < min) errors.add('$at: shorter than $min');
    if (max != null && length > max) errors.add('$at: longer than $max');
    final pattern = s['pattern'] as String?;
    if (pattern != null && !RegExp(pattern).hasMatch(value)) {
      errors.add('$at: "$value" does not match $pattern');
    }
    switch (s['format']) {
      case 'uuid':
        if (!_uuid.hasMatch(value)) errors.add('$at: "$value" is not a uuid');
      case 'date':
        if (!_date.hasMatch(value) || DateTime.tryParse(value) == null) {
          errors.add('$at: "$value" is not a date');
        }
      case 'date-time':
        if (!_dateTime.hasMatch(value) || DateTime.tryParse(value) == null) {
          errors.add('$at: "$value" is not a date-time');
        }
      case 'email':
        if (!_email.hasMatch(value)) {
          errors.add('$at: "$value" is not an email');
        }
    }
  }

  void _number(
    Map<String, Object?> s,
    num value,
    String at,
    List<String> errors,
  ) {
    final min = s['minimum'] as num?;
    final max = s['maximum'] as num?;
    final multipleOf = s['multipleOf'] as num?;
    if (min != null && value < min) errors.add('$at: $value < $min');
    if (max != null && value > max) errors.add('$at: $value > $max');
    if (multipleOf != null && value % multipleOf != 0) {
      errors.add('$at: $value is not a multiple of $multipleOf');
    }
  }

  Object? _resolve(Object? node) {
    var current = node;
    while (current is Map<String, Object?> && current.containsKey(r'$ref')) {
      final ref = current[r'$ref']! as String;
      if (!ref.startsWith('#/')) {
        throw StateError('Only local refs are supported: $ref');
      }
      Object? target = _doc;
      for (final part in ref.substring(2).split('/')) {
        target = (target! as Map<String, Object?>)[part];
      }
      current = target;
    }
    return current;
  }
}
