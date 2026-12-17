import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { mondayOf, todayIso } from '../../shared/dates';
import { TimerDockComponent } from '../timer/timer-dock.component';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TimerDockComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="bar">
      <strong class="brand">Stint</strong>
      <nav aria-label="Main" class="row">
        <a [routerLink]="['/day', today()]" routerLinkActive="active">Day</a>
        <a [routerLink]="['/week', monday()]" routerLinkActive="active">Week</a>
        <a routerLink="/projects" routerLinkActive="active">Projects</a>
        <a routerLink="/export" routerLinkActive="active">Export</a>
      </nav>
      <span class="spacer"></span>
      @if (realtime.status() !== 'open') {
        <span class="muted" role="status">{{ connectionLabel() }}</span>
      }
      <span class="muted">{{ auth.user()?.displayName }}</span>
      <button class="btn small" type="button" (click)="auth.logout()">Sign out</button>
    </header>
    <app-timer-dock />
    <router-outlet />
  `,
  styles: `
    .bar {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      padding: var(--space-2) var(--space-4);
      background: var(--color-surface);
      border-bottom: 1px solid var(--color-border);
    }
    nav a {
      padding: var(--space-1) var(--space-2);
      border-radius: var(--radius);
      text-decoration: none;
      color: var(--color-text);
    }
    nav a.active {
      background: var(--color-accent);
      color: var(--color-accent-contrast);
    }
  `,
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly realtime = inject(RealtimeService);
  private readonly now = inject(NOW);

  protected today(): string {
    return todayIso(this.now());
  }

  protected monday(): string {
    return mondayOf(this.today());
  }

  protected connectionLabel(): string {
    return this.realtime.status() === 'idle' ? 'Offline' : 'Reconnecting…';
  }
}
