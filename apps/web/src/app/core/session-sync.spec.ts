import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EntriesStore } from '../stores/entries.store';
import { ProjectsStore } from '../stores/projects.store';
import { TimerStore } from '../stores/timer.store';
import { WeekStore } from '../stores/week.store';
import { AuthService, AuthStatus } from './auth/auth.service';
import { RealtimeService } from './realtime/realtime.service';
import { SessionSync } from './session-sync';

describe('SessionSync', () => {
  let status: ReturnType<typeof signal<AuthStatus>>;
  const realtime = { connect: vi.fn(), disconnect: vi.fn() };
  const projects = { load: vi.fn(() => Promise.resolve()), reset: vi.fn() };
  const timer = { load: vi.fn(() => Promise.resolve()), reset: vi.fn() };
  const entries = { load: vi.fn(() => Promise.resolve()), reset: vi.fn() };
  const week = { load: vi.fn(() => Promise.resolve()), reset: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    status = signal<AuthStatus>('unknown');
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { status: status.asReadonly() } },
        { provide: RealtimeService, useValue: realtime },
        { provide: ProjectsStore, useValue: projects },
        { provide: TimerStore, useValue: timer },
        { provide: EntriesStore, useValue: entries },
        { provide: WeekStore, useValue: week },
      ],
    });
    TestBed.inject(SessionSync);
  });

  function expectNothingCalled(): void {
    for (const fn of [
      realtime.connect,
      realtime.disconnect,
      projects.load,
      projects.reset,
      timer.load,
      timer.reset,
      entries.reset,
      week.reset,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  }

  it('does nothing while the status is unknown', () => {
    TestBed.tick();
    expectNothingCalled();
  });

  it('authenticated -> connects realtime and loads projects and timer', () => {
    status.set('authenticated');
    TestBed.tick();
    expect(realtime.connect).toHaveBeenCalledTimes(1);
    expect(projects.load).toHaveBeenCalledTimes(1);
    expect(timer.load).toHaveBeenCalledTimes(1);
    expect(realtime.disconnect).not.toHaveBeenCalled();
    expect(projects.reset).not.toHaveBeenCalled();
    // Range-scoped stores load on demand from their pages.
    expect(entries.load).not.toHaveBeenCalled();
    expect(week.load).not.toHaveBeenCalled();
  });

  it('anonymous -> disconnects realtime and resets every store', () => {
    status.set('anonymous');
    TestBed.tick();
    expect(realtime.disconnect).toHaveBeenCalledTimes(1);
    expect(projects.reset).toHaveBeenCalledTimes(1);
    expect(timer.reset).toHaveBeenCalledTimes(1);
    expect(entries.reset).toHaveBeenCalledTimes(1);
    expect(week.reset).toHaveBeenCalledTimes(1);
    expect(realtime.connect).not.toHaveBeenCalled();
    expect(projects.load).not.toHaveBeenCalled();
  });

  it('follows sign-in, sign-out and sign-in again', () => {
    status.set('authenticated');
    TestBed.tick();
    status.set('anonymous');
    TestBed.tick();
    status.set('authenticated');
    TestBed.tick();
    expect(realtime.connect).toHaveBeenCalledTimes(2);
    expect(realtime.disconnect).toHaveBeenCalledTimes(1);
    expect(projects.load).toHaveBeenCalledTimes(2);
    expect(timer.load).toHaveBeenCalledTimes(2);
    expect(entries.reset).toHaveBeenCalledTimes(1);
  });

  it('does not re-run when the status signal is set to the same value', () => {
    status.set('authenticated');
    TestBed.tick();
    status.set('authenticated');
    TestBed.tick();
    expect(realtime.connect).toHaveBeenCalledTimes(1);
    expect(projects.load).toHaveBeenCalledTimes(1);
  });
});
