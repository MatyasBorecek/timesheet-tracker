import 'package:shelf/shelf.dart';
import 'package:shelf_router/shelf_router.dart';
import 'package:stint_core/stint_core.dart';

import '../errors.dart';
import '../http/auth.dart';
import '../http/body.dart';
import '../http/responses.dart';
import '../http/validation.dart';
import '../services/entry_service.dart';
import '../services/export_service.dart';
import '../services/project_service.dart';
import '../services/report_service.dart';
import '../services/timer_service.dart';
import 'auth_routes.dart' show apiPrefix;

/// Projects, entries, timer and reports.
class DataRoutes {
  DataRoutes({
    required RequestAuthenticator authenticator,
    required ProjectService projects,
    required EntryService entries,
    required TimerService timer,
    required ReportService reports,
    required ExportService exports,
  }) : _authn = authenticator,
       _projects = projects,
       _entries = entries,
       _timer = timer,
       _reports = reports,
       _exports = exports;

  final RequestAuthenticator _authn;
  final ProjectService _projects;
  final EntryService _entries;
  final TimerService _timer;
  final ReportService _reports;
  final ExportService _exports;

  static final _hexColor = RegExp(r'^#[0-9A-Fa-f]{6}$');

  void register(Router r) {
    r.get('$apiPrefix/projects', _listProjects);
    r.post('$apiPrefix/projects', _createProject);
    r.patch('$apiPrefix/projects/<id>', _updateProject);
    r.delete('$apiPrefix/projects/<id>', _deleteProject);

    r.get('$apiPrefix/entries', _listEntries);
    r.post('$apiPrefix/entries', _createEntry);
    r.patch('$apiPrefix/entries/<id>', _updateEntry);
    r.delete('$apiPrefix/entries/<id>', _deleteEntry);

    r.get('$apiPrefix/timer', _getTimer);
    r.patch('$apiPrefix/timer', _updateTimer);
    r.delete('$apiPrefix/timer', _discardTimer);
    r.post('$apiPrefix/timer/start', _startTimer);
    r.post('$apiPrefix/timer/stop', _stopTimer);

    r.get('$apiPrefix/reports/week', _weekReport);
    r.get('$apiPrefix/reports/export', _export);
  }

  // ---- projects ----

  Future<Response> _listProjects(Request request) async {
    final userId = _authn.userId(request);
    final errors = <FieldError>[];
    final includeArchived =
        queryBool(request.url.queryParameters, 'includeArchived', errors) ??
        false;
    _throwIf(errors);
    return ok([
      for (final p in await _projects.list(
        userId,
        includeArchived: includeArchived,
      ))
        p.toJson(),
    ]);
  }

  Future<Response> _createProject(Request request) async {
    final userId = _authn.userId(request);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({'name', 'color', 'clientName'});
    final name = body.string('name', min: 1, max: 80);
    final color = _color(body, required: true);
    final (_, clientName) = body.nullableString('clientName', max: 80);
    body.check();
    final project = await _projects.create(
      userId,
      name: name!,
      color: color!,
      clientName: clientName,
    );
    return created(project.toJson());
  }

  Future<Response> _updateProject(Request request, String id) async {
    final userId = _authn.userId(request);
    final projectId = pathId(id);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({'name', 'color', 'clientName', 'archived'});
    final name = body.optString('name', min: 1, max: 80);
    final color = _color(body, required: false);
    final (clientNameSet, clientName) = body.nullableString(
      'clientName',
      max: 80,
    );
    final archived = body.optBool('archived');
    if (body.json.isEmpty) {
      body.add('body', 'must contain at least one property');
    }
    body.check();
    final project = await _projects.update(
      userId,
      projectId,
      ProjectPatch(
        name: name,
        color: color,
        clientNameSet: clientNameSet,
        clientName: clientName,
        archived: archived,
      ),
    );
    return ok(project.toJson());
  }

  Future<Response> _deleteProject(Request request, String id) async {
    final userId = _authn.userId(request);
    await _projects.delete(userId, pathId(id));
    return noContent();
  }

  String? _color(BodyReader body, {required bool required}) {
    final value = body.json['color'];
    if (value == null && !body.has('color')) {
      if (required) body.add('color', 'is required');
      return null;
    }
    if (value is! String || !_hexColor.hasMatch(value)) {
      body.add('color', 'must be a hex color like #RRGGBB');
      return null;
    }
    return value;
  }

  // ---- entries ----

  Future<Response> _listEntries(Request request) async {
    final userId = _authn.userId(request);
    final query = request.url.queryParameters;
    final errors = <FieldError>[];
    final from = queryDate(query, 'from', errors);
    final to = queryDate(query, 'to', errors);
    final projectId = queryUuid(query, 'projectId', errors);
    _throwIf(errors);
    final entries = await _entries.list(
      userId,
      from: from!,
      to: to!,
      projectId: projectId,
    );
    return ok([for (final e in entries) e.toJson()]);
  }

  Future<Response> _createEntry(Request request) async {
    final userId = _authn.userId(request);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({
      'projectId',
      'date',
      'startMinute',
      'durationMinutes',
      'note',
    });
    final projectId = body.uuid('projectId');
    final date = body.date('date');
    final startMinute = body.integer(
      'startMinute',
      min: 0,
      max: 1425,
      multipleOf: 15,
    );
    final durationMinutes = body.integer(
      'durationMinutes',
      min: 15,
      max: 1440,
      multipleOf: 15,
    );
    final note = body.optString('note', min: 0, max: 500, trim: false);
    if (body.errors.isEmpty) {
      for (final e in validateSlot(
        startMinute: startMinute!,
        durationMinutes: durationMinutes!,
      )) {
        body.add(e.field, e.message);
      }
    }
    body.check();
    final entry = await _entries.create(
      userId,
      projectId: projectId!,
      date: date!,
      startMinute: startMinute!,
      durationMinutes: durationMinutes!,
      note: note ?? '',
    );
    return created(entry.toJson());
  }

  Future<Response> _updateEntry(Request request, String id) async {
    final userId = _authn.userId(request);
    final entryId = pathId(id);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({
      'projectId',
      'date',
      'startMinute',
      'durationMinutes',
      'note',
    });
    final patch = EntryPatch(
      projectId: body.optUuid('projectId'),
      date: body.optDate('date'),
      startMinute: body.optInteger(
        'startMinute',
        min: 0,
        max: 1425,
        multipleOf: 15,
      ),
      durationMinutes: body.optInteger(
        'durationMinutes',
        min: 15,
        max: 1440,
        multipleOf: 15,
      ),
      note: body.optString('note', min: 0, max: 500, trim: false),
    );
    if (body.json.isEmpty) {
      body.add('body', 'must contain at least one property');
    }
    body.check();
    return ok((await _entries.update(userId, entryId, patch)).toJson());
  }

  Future<Response> _deleteEntry(Request request, String id) async {
    final userId = _authn.userId(request);
    await _entries.delete(userId, pathId(id));
    return noContent();
  }

  // ---- timer ----

  Future<Response> _getTimer(Request request) async =>
      ok((await _timer.get(_authn.userId(request))).toJson());

  Future<Response> _startTimer(Request request) async {
    final userId = _authn.userId(request);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({'projectId', 'note', 'utcOffsetMinutes'});
    final projectId = body.uuid('projectId');
    final note = body.optString('note', min: 0, max: 500, trim: false);
    final offset = body.integer('utcOffsetMinutes', min: -840, max: 840);
    body.check();
    final state = await _timer.start(
      userId,
      projectId: projectId!,
      note: note ?? '',
      utcOffsetMinutes: offset!,
    );
    return created(state.toJson());
  }

  Future<Response> _updateTimer(Request request) async {
    final userId = _authn.userId(request);
    final body = BodyReader(await readJsonObject(request));
    body.allowOnly({'projectId', 'note'});
    final projectId = body.optUuid('projectId');
    final note = body.optString('note', min: 0, max: 500, trim: false);
    if (body.json.isEmpty) {
      body.add('body', 'must contain at least one property');
    }
    body.check();
    return ok(
      (await _timer.update(userId, projectId: projectId, note: note)).toJson(),
    );
  }

  Future<Response> _stopTimer(Request request) async =>
      ok((await _timer.stop(_authn.userId(request))).toJson());

  Future<Response> _discardTimer(Request request) async =>
      ok((await _timer.discard(_authn.userId(request))).toJson());

  // ---- reports ----

  Future<Response> _weekReport(Request request) async {
    final userId = _authn.userId(request);
    final errors = <FieldError>[];
    final weekStart = queryDate(
      request.url.queryParameters,
      'weekStart',
      errors,
    );
    _throwIf(errors);
    return ok((await _reports.week(userId, weekStart!)).toJson());
  }

  Future<Response> _export(Request request) async {
    final userId = _authn.userId(request);
    final query = request.url.queryParameters;
    final errors = <FieldError>[];
    final from = queryDate(query, 'from', errors);
    final to = queryDate(query, 'to', errors);
    final projectId = queryUuid(query, 'projectId', errors);
    var format = ExportFormat.csv;
    final rawFormat = query['format'];
    if (rawFormat != null) {
      final match = ExportFormat.values.where((f) => f.name == rawFormat);
      if (match.isEmpty) {
        errors.add(const FieldError('format', 'must be csv or json'));
      } else {
        format = match.first;
      }
    }
    _throwIf(errors);
    final file = await _exports.export(
      userId,
      from: from!,
      to: to!,
      format: format,
      projectId: projectId,
    );
    return Response.ok(
      file.bytes,
      headers: {
        'content-type': file.contentType,
        'content-disposition': 'attachment; filename="${file.filename}"',
        'cache-control': 'no-store',
      },
    );
  }

  void _throwIf(List<FieldError> errors) {
    if (errors.isNotEmpty) throw ApiException.validation(errors);
  }
}
