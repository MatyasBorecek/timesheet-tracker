import 'package:stint_core/stint_core.dart';
import 'package:uuid/uuid.dart';

import '../clock.dart';
import '../errors.dart';
import '../repositories/project_repository.dart';
import '../repositories/timer_repository.dart';
import 'unit_of_work.dart';

/// Partial update of a project. [clientNameSet] distinguishes "absent" from
/// an explicit `null` (which clears the client name).
class ProjectPatch {
  const ProjectPatch({
    this.name,
    this.color,
    this.clientNameSet = false,
    this.clientName,
    this.archived,
  });

  final String? name;
  final String? color;
  final bool clientNameSet;
  final String? clientName;
  final bool? archived;
}

class ProjectService {
  ProjectService({
    required ProjectRepository projects,
    required TimerRepository timers,
    required UnitOfWork unitOfWork,
    required Clock clock,
  }) : _projects = projects,
       _timers = timers,
       _uow = unitOfWork,
       _clock = clock;

  final ProjectRepository _projects;
  final TimerRepository _timers;
  final UnitOfWork _uow;
  final Clock _clock;
  static const _uuid = Uuid();

  Future<List<Project>> list(String userId, {required bool includeArchived}) =>
      _projects.list(userId, includeArchived: includeArchived);

  Future<Project> create(
    String userId, {
    required String name,
    required String color,
    String? clientName,
  }) {
    return _uow.run(userId, (events) async {
      if (await _projects.nameTaken(userId, name)) throw _nameTaken();
      final project = Project(
        id: _uuid.v4(),
        name: name,
        color: color,
        clientName: clientName,
        archived: false,
        createdAt: _clock(),
      );
      await _projects.insert(userId, project);
      events.add((at) => RealtimeEvent.projectUpserted(at, project));
      return project;
    });
  }

  Future<Project> update(String userId, String id, ProjectPatch patch) {
    return _uow.run(userId, (events) async {
      final current = await _projects.byId(userId, id);
      if (current == null) throw ApiException.notFound('Project');
      final name = patch.name ?? current.name;
      if (patch.name != null &&
          await _projects.nameTaken(userId, name, exceptId: id)) {
        throw _nameTaken();
      }
      final updated = Project(
        id: current.id,
        name: name,
        color: patch.color ?? current.color,
        clientName: patch.clientNameSet ? patch.clientName : current.clientName,
        archived: patch.archived ?? current.archived,
        createdAt: current.createdAt,
      );
      await _projects.update(userId, updated);
      events.add((at) => RealtimeEvent.projectUpserted(at, updated));
      return updated;
    });
  }

  Future<void> delete(String userId, String id) {
    return _uow.run(userId, (events) async {
      if (await _projects.byId(userId, id) == null) {
        throw ApiException.notFound('Project');
      }
      if (await _projects.hasEntries(userId, id) ||
          await _timers.usesProject(userId, id)) {
        throw ApiException.conflict(
          ErrorCode.projectHasEntries,
          'Project has entries',
          'The project has time entries or a running timer; archive it instead.',
        );
      }
      await _projects.delete(userId, id);
      events.add((at) => RealtimeEvent.projectDeleted(at, id));
    });
  }

  ApiException _nameTaken() => ApiException.conflict(
    ErrorCode.projectNameTaken,
    'Project name taken',
    'You already have a project with this name.',
  );
}
