import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IconComponent } from './icon.component';
import { ToastService } from './toast.service';

/**
 * Renders {@link ToastService} toasts. Each toast is its own live region (errors are alerts, the
 * rest polite status), so the container itself is not one: nested regions announce twice.
 */
@Component({
  selector: 'app-toast-host',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: `
    <div id="toasts">
      @for (t of toasts.toasts(); track t.id) {
        <div
          class="toast"
          [class.live]="t.kind === 'live'"
          [class.warn]="t.kind === 'warn'"
          [class.bad]="t.kind === 'bad'"
          [attr.role]="t.kind === 'bad' ? 'alert' : 'status'"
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
      }
    </div>
  `,
})
export class ToastHostComponent {
  protected readonly toasts = inject(ToastService);
  private readonly doc = inject(DOCUMENT);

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
