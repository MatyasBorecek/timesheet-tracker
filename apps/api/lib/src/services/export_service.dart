import 'dart:convert';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:stint_core/stint_core.dart';

import '../clock.dart';
import '../repositories/entry_repository.dart';
import '../repositories/project_repository.dart';
import 'entry_service.dart';

enum ExportFormat {
  csv('text/csv; charset=utf-8'),
  json('application/json');

  const ExportFormat(this.contentType);

  final String contentType;
}

/// A rendered export, ready to be sent as a download.
class ExportFile {
  const ExportFile({
    required this.contentType,
    required this.filename,
    required this.bytes,
  });

  final String contentType;
  final String filename;
  final Uint8List bytes;
}

class ExportService {
  ExportService({
    required EntryRepository entries,
    required ProjectRepository projects,
    required Clock clock,
    this.isolateThreshold = 2000,
  }) : _entries = entries,
       _projects = projects,
       _clock = clock;

  static const maxDays = 366;

  final EntryRepository _entries;
  final ProjectRepository _projects;
  final Clock _clock;

  /// Exports with at least this many entries are rendered in a separate isolate.
  final int isolateThreshold;

  Future<ExportFile> export(
    String userId, {
    required LocalDate from,
    required LocalDate to,
    required ExportFormat format,
    String? projectId,
  }) async {
    EntryService.checkRange(from, to, maxDays);
    final entries = await _entries.list(
      userId,
      from: from,
      to: to,
      projectId: projectId,
    );
    final used = entries.map((e) => e.projectId).toSet();
    final projects = await _projects.byIds(userId, used);
    final generatedAt = _clock();
    final heavy = entries.length >= isolateThreshold;

    Uint8List render() => switch (format) {
      ExportFormat.csv => renderCsv(entries, projects),
      ExportFormat.json => renderJson(from, to, generatedAt, entries, projects),
    };
    final bytes = heavy ? await Isolate.run(render) : render();
    return ExportFile(
      contentType: format.contentType,
      filename: 'stint-${from}_$to.${format.name}',
      bytes: bytes,
    );
  }

  static const _header = [
    'date',
    'start',
    'end',
    'durationMinutes',
    'project',
    'client',
    'note',
  ];

  /// RFC 4180 CSV (CRLF, quoted when needed) with a UTF-8 BOM for Excel.
  static Uint8List renderCsv(List<TimeEntry> entries, List<Project> projects) {
    final byId = {for (final p in projects) p.id: p};
    final out = StringBuffer();
    out.writeAll(_header.map(_cell), ',');
    out.write('\r\n');
    for (final e in entries) {
      final project = byId[e.projectId];
      out.writeAll([
        _cell(e.date.toString()),
        _cell(formatMinuteOfDay(e.startMinute)),
        _cell(formatMinuteOfDay(e.endMinute)),
        _cell(e.durationMinutes.toString()),
        _cell(project?.name ?? ''),
        _cell(project?.clientName ?? ''),
        _cell(e.note),
      ], ',');
      out.write('\r\n');
    }
    return Uint8List.fromList([
      0xEF,
      0xBB,
      0xBF,
      ...utf8.encode(out.toString()),
    ]);
  }

  static Uint8List renderJson(
    LocalDate from,
    LocalDate to,
    DateTime generatedAt,
    List<TimeEntry> entries,
    List<Project> projects,
  ) {
    final export = ExportJson(
      from: from,
      to: to,
      generatedAt: generatedAt,
      entries: entries,
      projects: projects,
    );
    return Uint8List.fromList(utf8.encode(jsonEncode(export.toJson())));
  }

  /// Quotes a CSV field; cells that a spreadsheet would evaluate as a formula
  /// get a leading apostrophe (CSV injection guard).
  static String _cell(String value) {
    var text = value;
    if (text.isNotEmpty && '=+-@\t\r'.contains(text[0])) text = "'$text";
    final needsQuotes = text.contains(RegExp(r'[",\r\n]'));
    return needsQuotes ? '"${text.replaceAll('"', '""')}"' : text;
  }
}
