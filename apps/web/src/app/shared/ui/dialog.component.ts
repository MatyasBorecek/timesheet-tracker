import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';
import { IconComponent } from './icon.component';

let nextId = 1;

/**
 * Native modal `<dialog>`: the platform gives focus trapping, Esc and the backdrop. On phones the
 * global styles turn it into a bottom sheet. Footer content goes in an element with `dlg-footer`.
 */
@Component({
  selector: 'app-dialog',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents', '(click)': 'onBackdrop($event)' },
  template: `
    <dialog
      #dlg
      [attr.aria-labelledby]="titleId"
      [style.width]="width() || null"
      (close)="onNativeClose()"
    >
      <div class="dlg-h">
        <h2 [id]="titleId">{{ heading() }}</h2>
        <button type="button" class="st-btn ghost icon" aria-label="Close" (click)="close()">
          <app-icon name="x" />
        </button>
      </div>
      <div class="dlg-b"><ng-content /></div>
      <ng-content select="[dlg-footer]" />
    </dialog>
  `,
})
export class DialogComponent {
  readonly open = input(false);
  readonly heading = input.required<string>();
  readonly width = input<string>('');
  /** Emitted whenever the dialog closes (Esc, backdrop, close button or `open` going false). */
  readonly closed = output<void>();

  protected readonly titleId = `dlg-title-${nextId++}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const el = this.dlg().nativeElement;
      if (this.open() && !el.open) {
        if (typeof el.showModal === 'function') el.showModal();
        else el.setAttribute('open', '');
        const target = el.querySelector<HTMLElement>(
          '[autofocus], .dlg-b input, .dlg-b select, .dlg-b textarea',
        );
        target?.focus();
      } else if (!this.open() && el.open) {
        this.closeElement(el);
      }
    });
  }

  close(): void {
    const el = this.dlg().nativeElement;
    if (el.open) this.closeElement(el);
    else this.closed.emit();
  }

  protected onNativeClose(): void {
    this.closed.emit();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dlg().nativeElement) this.close();
  }

  private closeElement(el: HTMLDialogElement): void {
    if (typeof el.close === 'function') {
      el.close();
    } else {
      // jsdom has no dialog API: emulate the close event.
      el.removeAttribute('open');
      el.dispatchEvent(new Event('close'));
    }
  }
}
