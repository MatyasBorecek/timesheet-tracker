import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { IconComponent } from './icon.component';
import { ToastService } from './toast.service';

/**
 * Renders {@link ToastService} toasts in two persistent live regions: errors in an alert region,
 * everything else in a polite one. The regions exist before any toast does, so screen readers
 * announce toasts as they are inserted; the toasts themselves carry no role (no nested regions).
 */
@Component({
  selector: 'app-toast-host',
  imports: [IconComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: `
    <div id="toasts">
      <div class="toast-region" aria-live="polite">
        @for (t of polite(); track t.id) {
          <ng-container *ngTemplateOutlet="toast; context: { $implicit: t }" />
        }
      </div>
      <div class="toast-region" role="alert">
        @for (t of alerts(); track t.id) {
          <ng-container *ngTemplateOutlet="toast; context: { $implicit: t }" />
        }
      </div>
    </div>
    <ng-template #toast let-t>
      <div
        class="toast"
        [class.live]="t.kind === 'live'"
        [class.warn]="t.kind === 'warn'"
        [class.bad]="t.kind === 'bad'"
        (mouseenter)="toasts.pause(t.id)"
        (mouseleave)="toasts.resume(t.id)"
        (focusin)="toasts.pause(t.id)"
        (focusout)="toasts.resume(t.id)"
      >
        <span class="msg">{{ t.message }}</span>
        @if (t.action; as action) {
          <button type="button" class="act" (click)="act(t.id)">{{ action.label }}</button>
        }
        <button type="button" class="x" aria-label="Dismiss" (click)="dismiss(t.id)">
          <app-icon name="x" [size]="16" />
        </button>
      </div>
    </ng-template>
  `,
})
export class ToastHostComponent {
  protected readonly toasts = inject(ToastService);
  private readonly doc = inject(DOCUMENT);
  protected readonly polite = computed(() => this.toasts.toasts().filter((t) => t.kind !== 'bad'));
  protected readonly alerts = computed(() => this.toasts.toasts().filter((t) => t.kind === 'bad'));

  protected act(id: number): void {
    this.moveFocusOut();
    this.toasts.act(id);
  }

  protected dismiss(id: number): void {
    this.moveFocusOut();
    this.toasts.dismiss(id);
  }

  /** The focused toast button is about to disappear; park focus on <main> instead of <body>. */
  private moveFocusOut(): void {
    const active = this.doc.activeElement;
    if (active && this.doc.getElementById('toasts')?.contains(active)) {
      this.doc.getElementById('main')?.focus({ preventScroll: true });
    }
  }
}
