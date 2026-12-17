import { Injectable, effect, inject } from '@angular/core';
import { untracked } from '@angular/core';
import { EntriesStore } from '../stores/entries.store';
import { ProjectsStore } from '../stores/projects.store';
import { TimerStore } from '../stores/timer.store';
import { WeekStore } from '../stores/week.store';
import { AuthService } from './auth/auth.service';
import { RealtimeService } from './realtime/realtime.service';

/** Starts/stops realtime and (re)loads or clears the stores when the sign-in state changes. */
@Injectable({ providedIn: 'root' })
export class SessionSync {
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly projects = inject(ProjectsStore);
  private readonly timer = inject(TimerStore);
  private readonly entries = inject(EntriesStore);
  private readonly week = inject(WeekStore);

  constructor() {
    effect(() => {
      const status = this.auth.status();
      untracked(() => {
        if (status === 'authenticated') {
          this.realtime.connect();
          void this.projects.load();
          void this.timer.load();
        } else if (status === 'anonymous') {
          this.realtime.disconnect();
          this.projects.reset();
          this.timer.reset();
          this.entries.reset();
          this.week.reset();
        }
      });
    });
  }
}
