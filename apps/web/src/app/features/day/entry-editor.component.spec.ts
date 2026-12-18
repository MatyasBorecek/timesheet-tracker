import type { Mock } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, TimeEntry, provideApiConfiguration } from '../../core/api/generated';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';
import { EntryEditorComponent } from './entry-editor.component';

const DAY = '2026-03-10';

const project = (id: string, name: string, archived = false): Project => ({
  id,
  name,
  color: '#336699',
  archived,
  createdAt: '2026-01-01T00:00:00Z',
});

const entry = (id: string, startMinute: number, durationMinutes: number): TimeEntry => ({
  id,
  date: DAY,
  startMinute,
  durationMinutes,
  projectId: 'p1',
  note: 'old note',
  source: 'manual',
  createdAt: '2026-03-10T08:00:00Z',
  updatedAt: '2026-03-10T08:00:00Z',
});

describe('EntryEditorComponent', () => {
  let fixture: ComponentFixture<EntryEditorComponent>;
  let http: HttpTestingController;
  let root: HTMLElement;
  let closed: Mock<() => void>;

  const a = entry('a', 540, 60); // 09:00-10:00
  const b = entry('b', 660, 60); // 11:00-12:00

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        {
          provide: RealtimeService,
          useValue: { events$: new Subject<never>(), resync$: new Subject<void>() },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);

    const projects = TestBed.inject(ProjectsStore).load();
    http
      .expectOne((r) => r.url === '/api/v1/projects')
      .flush([project('p1', 'Alpha'), project('p2', 'Beta'), project('p3', 'Old', true)]);
    await projects;

    const entries = TestBed.inject(EntriesStore).load({ from: DAY, to: DAY });
    http.expectOne((r) => r.url === '/api/v1/entries').flush([a, b]);
    await entries;

    fixture = TestBed.createComponent(EntryEditorComponent);
    root = fixture.nativeElement as HTMLElement;
    closed = vi.fn<() => void>();
    fixture.componentInstance.closed.subscribe(closed);
    fixture.componentRef.setInput('entry', a);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  const select = (id: string): HTMLSelectElement =>
    root.querySelector<HTMLSelectElement>(`#${id}`)!;
  const button = (label: string): HTMLButtonElement =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const selectedLabel = (id: string): string =>
    select(id).selectedOptions[0]?.textContent?.trim() ?? '';

  function choose(id: string, label: string): void {
    const el = select(id);
    const option = Array.from(el.options).find((o) => o.textContent?.trim() === label);
    if (!option) throw new Error(`No option "${label}" in #${id}`);
    el.value = option.value;
    el.dispatchEvent(new Event('change'));
  }

  function setNote(value: string): void {
    const el = root.querySelector<HTMLInputElement>('#ed-note')!;
    el.value = value;
    el.dispatchEvent(new Event('input'));
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const alertText = (): string => root.querySelector('[role="alert"]')?.textContent?.trim() ?? '';

  it('prefills the form from the entry', () => {
    expect(selectedLabel('ed-project')).toBe('Alpha');
    expect(selectedLabel('ed-start')).toBe('09:00');
    expect(selectedLabel('ed-end')).toBe('10:00');
    expect(root.querySelector<HTMLInputElement>('#ed-note')!.value).toBe('old note');
  });

  it('offers active projects plus the entry own archived project', async () => {
    const options = (): string[] =>
      Array.from(select('ed-project').options).map((o) => o.textContent?.trim() ?? '');
    expect(options()).toEqual(['Alpha', 'Beta']);

    fixture.componentRef.setInput('entry', { ...a, projectId: 'p3' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(options()).toEqual(['Old', 'Alpha', 'Beta']);
  });

  it('offers 15-minute times from 00:00 to 23:45 for start and 00:15 to 24:00 for end', () => {
    const start = Array.from(select('ed-start').options).map((o) => o.textContent?.trim());
    const end = Array.from(select('ed-end').options).map((o) => o.textContent?.trim());
    expect(start).toHaveLength(96);
    expect(start[0]).toBe('00:00');
    expect(start.at(-1)).toBe('23:45');
    expect(end).toHaveLength(96);
    expect(end[0]).toBe('00:15');
    expect(end.at(-1)).toBe('24:00');
  });

  it('save sends a PATCH with the edited values and closes', async () => {
    choose('ed-project', 'Beta');
    choose('ed-end', '10:30');
    setNote('  new note ');
    button('Save').click();

    const req = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/entries/a');
    expect(req.request.body).toEqual({
      projectId: 'p2',
      startMinute: 540,
      durationMinutes: 90,
      note: 'new note',
    });
    req.flush({ ...a, projectId: 'p2', durationMinutes: 90, note: 'new note' });
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    expect(
      TestBed.inject(EntriesStore)
        .forDate(DAY)
        .find((e) => e.id === 'a'),
    ).toMatchObject({ durationMinutes: 90, projectId: 'p2' });
  });

  it('can end at midnight (24:00)', async () => {
    choose('ed-start', '23:00');
    choose('ed-end', '24:00');
    button('Save').click();
    const req = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/entries/a');
    expect(req.request.body).toMatchObject({ startMinute: 1380, durationMinutes: 60 });
    req.flush({ ...a, startMinute: 1380, durationMinutes: 60 });
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });

  it('rejects an end equal to the start without a request', async () => {
    choose('ed-start', '10:00');
    choose('ed-end', '10:00');
    button('Save').click();
    await settle();

    expect(alertText()).toBe('End must be after start.');
    http.expectNone('/api/v1/entries/a');
    expect(closed).not.toHaveBeenCalled();
  });

  it('rejects an end before the start without a request', async () => {
    choose('ed-start', '10:00');
    choose('ed-end', '09:30');
    button('Save').click();
    await settle();

    expect(alertText()).toBe('End must be after start.');
    http.expectNone('/api/v1/entries/a');
  });

  it('rejects a range that overlaps another entry without a request', async () => {
    choose('ed-end', '11:15'); // runs into b (11:00-12:00)
    button('Save').click();
    await settle();

    expect(alertText()).toBe('This overlaps another entry on the same day.');
    http.expectNone('/api/v1/entries/a');
    expect(closed).not.toHaveBeenCalled();
  });

  it('accepts a range that only touches another entry', async () => {
    choose('ed-end', '11:00'); // touches b
    button('Save').click();
    const req = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/entries/a');
    expect(req.request.body).toMatchObject({ startMinute: 540, durationMinutes: 120 });
    req.flush({ ...a, durationMinutes: 120 });
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  });

  it('keeps the editor open and shows the server error when saving fails', async () => {
    setNote('changed');
    button('Save').click();
    http
      .expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/entries/a')
      .flush(
        { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL', detail: 'Oops' },
        { status: 500, statusText: 'Server Error' },
      );
    await settle();

    expect(alertText()).toBe('Oops');
    expect(closed).not.toHaveBeenCalled();
    expect(button('Save').disabled).toBe(false);
    // the optimistic change was rolled back in the store
    expect(TestBed.inject(EntriesStore).forDate(DAY)[0].note).toBe('old note');
  });

  it('shows a field error when the server rejects the note', async () => {
    button('Save').click();
    http
      .expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/entries/a')
      .flush(
        {
          type: 'about:blank',
          title: 'Validation failed',
          status: 400,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'note', message: 'Note is too long.' }],
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    expect(root.querySelector('.field-error')?.textContent).toBe('Note is too long.');
    expect(closed).not.toHaveBeenCalled();
  });

  it('delete sends a DELETE and closes', async () => {
    button('Delete').click();
    http
      .expectOne((r) => r.method === 'DELETE' && r.url === '/api/v1/entries/a')
      .flush(null, { status: 204, statusText: 'No Content' });
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    expect(
      TestBed.inject(EntriesStore)
        .forDate(DAY)
        .map((e) => e.id),
    ).toEqual(['b']);
  });

  it('cancel closes without any request', () => {
    button('Cancel').click();
    expect(closed).toHaveBeenCalledTimes(1);
    http.expectNone('/api/v1/entries/a');
  });

  it('disables save and delete for an entry that is still being created', async () => {
    fixture.componentRef.setInput('entry', { ...a, id: 'tmp-1' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(button('Save').disabled).toBe(true);
    expect(button('Delete').disabled).toBe(true);
    expect(root.textContent).toContain('Saving…');
  });

  it('resets the form when another entry is shown', async () => {
    choose('ed-end', '10:30');
    fixture.componentRef.setInput('entry', b);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(selectedLabel('ed-start')).toBe('11:00');
    expect(selectedLabel('ed-end')).toBe('12:00');
  });

  it('moves focus to the project field when an entry is shown, not on its echo', async () => {
    document.body.appendChild(root);
    try {
      fixture.componentRef.setInput('entry', b);
      await settle();
      expect(document.activeElement).toBe(select('ed-project'));

      root.querySelector<HTMLInputElement>('#ed-note')!.focus();
      fixture.componentRef.setInput('entry', { ...b, note: 'echo' });
      await settle();
      expect(document.activeElement?.id).toBe('ed-note');
    } finally {
      root.remove();
    }
  });

  it('keeps typed input when the same entry is replaced by a realtime echo', async () => {
    choose('ed-end', '10:30');
    fixture.componentRef.setInput('entry', { ...a, updatedAt: '2026-03-10T10:00:00Z' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(selectedLabel('ed-end')).toBe('10:30');
  });

  it('takes over untouched fields from a realtime change while the user types', async () => {
    const note = root.querySelector<HTMLInputElement>('#ed-note')!;
    note.value = 'typing';
    note.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('entry', { ...a, startMinute: 600, durationMinutes: 30 });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(note.value).toBe('typing');
    expect(selectedLabel('ed-start')).toBe('10:00');
    expect(selectedLabel('ed-end')).toBe('10:30');
  });
});
