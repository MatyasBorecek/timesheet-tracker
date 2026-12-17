import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiError, toApiError } from '../core/api/api-error';
import { Api, CreateProjectRequest, Project, UpdateProjectRequest } from '../core/api/generated';
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from '../core/api/generated/functions';
import { RealtimeService } from '../core/realtime/realtime.service';
import { StintEvent } from '../core/realtime/events';

const byName = (a: Project, b: Project): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

const MAX_LOAD_ATTEMPTS = 3;

@Injectable({ providedIn: 'root' })
export class ProjectsStore {
  private readonly api = inject(Api);
  private readonly realtime = inject(RealtimeService);

  private loadSeq = 0;
  private mutations = 0;

  private readonly _items = signal<Project[]>([]);
  private readonly _loaded = signal(false);
  private readonly _loading = signal(false);
  private readonly _error = signal<ApiError | null>(null);

  /** All projects, archived included (entries may still reference them). */
  readonly items = this._items.asReadonly();
  readonly loaded = this._loaded.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly active = computed(() => this._items().filter((p) => !p.archived));
  readonly byId = computed(() => new Map(this._items().map((p) => [p.id, p])));

  constructor() {
    this.realtime.events$.pipe(takeUntilDestroyed()).subscribe((event) => this.onEvent(event));
    this.realtime.resync$.pipe(takeUntilDestroyed()).subscribe(() => void this.load());
  }

  get(id: string): Project | undefined {
    return this.byId().get(id);
  }

  async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this._loading.set(true);
    try {
      // A create/update/delete that lands while the list is in flight makes the response
      // possibly stale; fetch again (bounded) rather than overwrite the newer local state.
      for (let attempt = 0; attempt < MAX_LOAD_ATTEMPTS; attempt++) {
        const mutations = this.mutations;
        const projects = await this.api.invoke(listProjects, { includeArchived: true });
        if (seq !== this.loadSeq) return;
        if (mutations !== this.mutations && attempt < MAX_LOAD_ATTEMPTS - 1) continue;
        this._items.set([...projects].sort(byName));
        break;
      }
      this._error.set(null);
      this._loaded.set(true);
    } catch (error) {
      if (seq === this.loadSeq) this._error.set(toApiError(error));
    } finally {
      if (seq === this.loadSeq) this._loading.set(false);
    }
  }

  async create(body: CreateProjectRequest): Promise<Project> {
    const project = await this.call(() => this.api.invoke(createProject, { body }));
    this.upsert(project);
    return project;
  }

  async update(id: string, body: UpdateProjectRequest): Promise<Project> {
    const project = await this.call(() => this.api.invoke(updateProject, { projectId: id, body }));
    this.upsert(project);
    return project;
  }

  archive(id: string, archived = true): Promise<Project> {
    return this.update(id, { archived });
  }

  async remove(id: string): Promise<void> {
    await this.call(() => this.api.invoke(deleteProject, { projectId: id }));
    this.removeLocal(id);
  }

  upsert(project: Project): void {
    this.mutations++;
    this._items.update((items) =>
      [...items.filter((p) => p.id !== project.id), project].sort(byName),
    );
  }

  reset(): void {
    this.loadSeq++;
    this._loading.set(false);
    this._items.set([]);
    this._loaded.set(false);
    this._error.set(null);
  }

  private removeLocal(id: string): void {
    this.mutations++;
    this._items.update((items) => items.filter((p) => p.id !== id));
  }

  private onEvent(event: StintEvent): void {
    if (event.type === 'project.upserted') this.upsert(event.project);
    else if (event.type === 'project.deleted') this.removeLocal(event.id);
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw toApiError(error);
    }
  }
}
