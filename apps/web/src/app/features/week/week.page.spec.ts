import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Project, WeekSummary, provideApiConfiguration } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { formatDateLong } from '../../shared/dates';
import { ProjectsStore } from '../../stores/projects.store';
import { WeekPage } from './week.page';

const WEEK = '2026-03-09'; // Monday

const project = (id: string, name: string): Project => ({
  id,
  name,
  color: '#336699',
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
});

const dates = [
  '2026-03-09',
  '2026-03-10',
  '2026-03-11',
  '2026-03-12',
  '2026-03-13',
  '2026-03-14',
  '2026-03-15',
];

const summary = (minutesByDay: number[], extra: Partial<WeekSummary> = {}): WeekSummary => {
  const byProject = new Map<string, number>();
  const days = dates.map((date, i) => {
    const minutes = minutesByDay[i] ?? 0;
    if (minutes) byProject.set('p1', (byProject.get('p1') ?? 0) + minutes);
    return {
      date,
      totalMinutes: minutes,
      byProject: minutes ? [{ projectId: 'p1', minutes }] : [],
    };
  });
  return {
    weekStart: WEEK,
    weekEnd: '2026-03-15',
    targetMinutes: 2400,
    totalMinutes: minutesByDay.reduce((a, b) => a + b, 0),
    byProject: Array.from(byProject, ([projectId, minutes]) => ({ projectId, minutes })),
    days,
    ...extra,
  };
};

describe('WeekPage', () => {
  let fixture: ComponentFixture<WeekPage>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        {
          provide: RealtimeService,
          useValue: { events$: new Subject<never>(), resync$: new Subject<void>() },
        },
        { provide: NOW, useValue: () => Date.parse('2026-03-11T12:00:00') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const weekReq = () =>
    http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/reports/week');

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function open(weekStart: string): Promise<void> {
    fixture = TestBed.createComponent(WeekPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('weekStart', weekStart);
    fixture.detectChanges();
  }

  async function openWith(data: WeekSummary): Promise<void> {
    const projects = TestBed.inject(ProjectsStore).load();
    http.expectOne((r) => r.url === '/api/v1/projects').flush([project('p1', 'Alpha')]);
    await projects;
    await open(WEEK);
    const req = weekReq();
    expect(req.request.params.get('weekStart')).toBe(WEEK);
    req.flush(data);
    await settle();
  }

  it('renders total, target, progress, days and per-project breakdown', async () => {
    await openWith(summary([480, 480, 240]));

    expect(root.querySelector('[data-testid="week-total"]')?.textContent).toContain('20:00 h');
    expect(root.textContent).toContain('of 40:00 h target');
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');
    expect(root.querySelector('[data-testid="week-empty"]')).toBeNull();

    const dayLinks = Array.from(root.querySelectorAll('section[aria-labelledby="by-day"] li a'));
    expect(dayLinks.map((a) => a.getAttribute('href'))).toEqual(dates.map((d) => `/day/${d}`));
    expect(dayLinks[0]?.getAttribute('aria-label')).toBe(
      `${formatDateLong('2026-03-09')}: 8 h (Alpha 8 h). Open day.`,
    );
    expect(dayLinks.map((a) => a.getAttribute('aria-label')?.replace(/^.*: /, ''))).toEqual([
      '8 h (Alpha 8 h). Open day.',
      '8 h (Alpha 8 h). Open day.',
      '4 h (Alpha 4 h). Open day.',
      'nothing booked. Open day.',
      'nothing booked. Open day.',
      'nothing booked. Open day.',
      'nothing booked. Open day.',
    ]);
    const bars = Array.from(root.querySelectorAll('section[aria-labelledby="by-day"] .col .val'));
    expect(bars.map((e) => e.textContent?.trim())).toEqual(['8:00', '8:00', '4:00']);
    // Bar tooltips carry the same text as the accessible name, minus the action.
    expect(dayLinks[2]?.getAttribute('title')).toBe(
      `${formatDateLong('2026-03-11')}: 4 h (Alpha 4 h)`,
    );
    expect(root.querySelector('.col.today')?.getAttribute('href')).toBe('/day/2026-03-11');
    expect(root.querySelectorAll('.col.future')).toHaveLength(4);

    const projectRow = root.querySelector('section[aria-labelledby="by-project"] li');
    expect(projectRow?.textContent).toContain('Alpha');
    expect(projectRow?.textContent).toContain('100%');
    expect(projectRow?.textContent).toContain('20:00 h');
  });

  it('shows the heading and navigation links of the week', async () => {
    await openWith(summary([60]));
    expect(root.querySelector('h1')?.textContent).toContain('Week of');
    expect(root.querySelector('a[aria-label="Previous week"]')?.getAttribute('href')).toBe(
      '/week/2026-03-02',
    );
    expect(root.querySelector('a[aria-label="Next week"]')?.getAttribute('href')).toBe(
      '/week/2026-03-16',
    );
    expect(root.querySelector('a[href="/week/2026-03-09"]')?.textContent).toContain('This week');
  });

  it('caps progress at 100 % when over target and draws the second lap', async () => {
    await openWith(summary([3000], { targetMinutes: 1200 }));
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
    expect(root.textContent).toContain('Target reached');
    expect(root.querySelector('.ring-val.over')).not.toBeNull();
    expect(root.querySelector('.ring-over')).not.toBeNull();
  });

  it('shows the percentage chip and stat tiles below target', async () => {
    await openWith(summary([480, 480, 240]));
    expect(root.querySelector('.stat-line .chip')?.textContent?.trim()).toBe('50%');
    expect(root.querySelector('.ring-over')).toBeNull();
    const tiles = Array.from(root.querySelectorAll('.tile')).map((t) =>
      t.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(tiles[0]).toContain('Remaining 20 h 00');
    expect(tiles[2]).toContain('Mon');
    expect(tiles[3]).toContain('top: Alpha');
  });

  it('pins a project row to highlight its blocks and unpins on a second click', async () => {
    await openWith(
      summary([120], {
        byProject: [
          { projectId: 'p1', minutes: 60 },
          { projectId: 'p2', minutes: 60 },
        ],
        days: dates.map((date, i) => ({
          date,
          totalMinutes: i === 0 ? 120 : 0,
          byProject:
            i === 0
              ? [
                  { projectId: 'p1', minutes: 60 },
                  { projectId: 'p2', minutes: 60 },
                ]
              : [],
        })),
      }),
    );
    const rows = root.querySelectorAll<HTMLButtonElement>('button.pb');
    expect(rows).toHaveLength(2);
    rows[0].click();
    fixture.detectChanges();
    expect(rows[0].getAttribute('aria-pressed')).toBe('true');
    const segments = Array.from(root.querySelectorAll<HTMLElement>('.col .stack i'));
    expect(segments.map((i) => i.style.opacity)).toEqual(['0.22', '1']);
    rows[0].click();
    fixture.detectChanges();
    expect(rows[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the empty state when nothing is booked', async () => {
    await openWith(summary([]));
    expect(root.querySelector('[data-testid="week-empty"]')?.textContent).toContain(
      'Nothing booked this week yet.',
    );
    expect(root.querySelector('section[aria-labelledby="by-project"] li')).toBeNull();
    expect(root.querySelector('[data-testid="week-empty"] a')?.getAttribute('href')).toBe(
      '/day/2026-03-11',
    );
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
  });

  it('falls back to "Unknown project" for projects that are not loaded', async () => {
    await open(WEEK);
    weekReq().flush(summary([60], { byProject: [{ projectId: 'zzz', minutes: 60 }] }));
    await settle();
    expect(root.textContent).toContain('Unknown project');
  });

  it('rejects a date that is not a Monday without loading', async () => {
    await open('2026-03-10');
    fixture.detectChanges();

    expect(root.querySelector('[data-testid="week-invalid"]')?.textContent).toContain('2026-03-10');
    expect(root.querySelector('[data-testid="week-invalid"] a')?.getAttribute('href')).toBe(
      '/week/2026-03-09',
    );
    http.expectNone('/api/v1/reports/week');
  });

  it('rejects a malformed week', async () => {
    await open('garbage');
    expect(root.querySelector('[data-testid="week-invalid"]')).not.toBeNull();
    http.expectNone('/api/v1/reports/week');
  });

  it('shows a loading state until the summary arrives', async () => {
    await open(WEEK);
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Loading');
    weekReq().flush(summary([60]));
    await settle();
    expect(root.querySelector('[role="status"]')).toBeNull();
  });

  it('shows an error with a working retry', async () => {
    await open(WEEK);
    weekReq().flush(
      { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL', detail: 'Busy' },
      { status: 500, statusText: 'Server Error' },
    );
    await settle();

    const alert = root.querySelector('.banner[role="alert"]');
    expect(alert?.textContent).toContain('Couldn’t load this week');
    expect(alert?.textContent).toContain('Busy');
    expect(root.querySelector('[data-testid="week-total"]')).toBeNull();

    alert!.querySelector<HTMLButtonElement>('button')!.click();
    weekReq().flush(summary([120]));
    await settle();

    expect(root.querySelector('.banner[role="alert"]')).toBeNull();
    expect(root.querySelector('[data-testid="week-total"]')?.textContent).toContain('2:00 h');
  });

  it('loads another week when the input changes', async () => {
    await openWith(summary([60]));
    fixture.componentRef.setInput('weekStart', '2026-03-16');
    fixture.detectChanges();
    const req = weekReq();
    expect(req.request.params.get('weekStart')).toBe('2026-03-16');
    req.flush(summary([], { weekStart: '2026-03-16', weekEnd: '2026-03-22' }));
    await settle();
    expect(root.querySelector('[data-testid="week-empty"]')).not.toBeNull();
  });

  describe('weekly target', () => {
    const user = {
      id: 'u1',
      email: 'a@b.c',
      displayName: 'Ada',
      weeklyTargetMinutes: 1800,
      createdAt: '2026-01-01T00:00:00Z',
    };
    const button = (label: string): HTMLButtonElement =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === label,
      )!;

    it('saves a new target, rounds to 15 minutes and reloads the week', async () => {
      await openWith(summary([60]));
      button('Change target').click();
      await settle();

      const input = root.querySelector<HTMLInputElement>('#target-hours')!;
      expect(input.value).toBe('40');
      input.value = '30.1';
      input.dispatchEvent(new Event('input'));
      button('Save').click();

      const patch = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/me');
      expect(patch.request.body).toEqual({ weeklyTargetMinutes: 1800 });
      patch.flush(user);
      await vi.waitFor(() =>
        expect(TestBed.inject(AuthService).user()?.weeklyTargetMinutes).toBe(1800),
      );
      weekReq().flush(summary([60], { targetMinutes: 1800 }));
      await settle();

      expect(root.textContent).toContain('of 30:00 h target');
      expect(root.querySelector('#target-hours')).toBeNull();
    });

    it('rejects an out-of-range target without a request', async () => {
      await openWith(summary([60]));
      button('Change target').click();
      await settle();

      const input = root.querySelector<HTMLInputElement>('#target-hours')!;
      input.value = '200';
      input.dispatchEvent(new Event('input'));
      button('Save').click();
      await settle();

      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'Enter a target between 0 and 168 hours.',
      );
      http.expectNone('/api/v1/me');
    });

    it.each([
      ['empty (null model value)', ''],
      ['negative', '-1'],
    ])('rejects a %s target without a request', async (_name, value) => {
      await openWith(summary([60]));
      button('Change target').click();
      await settle();

      const input = root.querySelector<HTMLInputElement>('#target-hours')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      button('Save').click();
      await settle();

      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'Enter a target between 0 and 168 hours.',
      );
      expect(root.querySelector('#target-hours')).not.toBeNull(); // editor stays open
      http.expectNone('/api/v1/me');
    });

    it('accepts an explicit 0 target (distinct from empty)', async () => {
      await openWith(summary([60]));
      button('Change target').click();
      await settle();

      const input = root.querySelector<HTMLInputElement>('#target-hours')!;
      input.value = '0';
      input.dispatchEvent(new Event('input'));
      button('Save').click();

      const patch = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/me');
      expect(patch.request.body).toEqual({ weeklyTargetMinutes: 0 });
      patch.flush({ ...user, weeklyTargetMinutes: 0 });
      await vi.waitFor(() =>
        expect(TestBed.inject(AuthService).user()?.weeklyTargetMinutes).toBe(0),
      );
      weekReq().flush(summary([60], { targetMinutes: 0 }));
      await settle();
    });

    it('cancel leaves the target unchanged', async () => {
      await openWith(summary([60]));
      button('Change target').click();
      await settle();
      button('Cancel').click();
      await settle();
      expect(root.querySelector('#target-hours')).toBeNull();
      http.expectNone('/api/v1/me');
    });
  });
});
