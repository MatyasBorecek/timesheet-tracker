import { TestBed } from '@angular/core/testing';
import { ToastHostComponent } from './toast-host.component';
import { ToastService } from './toast.service';

describe('ToastHostComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(ToastHostComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('renders the live regions before any toast exists', () => {
    const { root } = render();
    expect(root.querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(root.querySelectorAll('.toast')).toHaveLength(0);
  });

  it('puts errors in the alert region and the rest in the polite one', () => {
    const { fixture, root } = render();
    const toasts = TestBed.inject(ToastService);
    toasts.success('Saved');
    toasts.warn('Deleted');
    toasts.error(new Error('Boom'));
    fixture.detectChanges();

    const text = (sel: string) =>
      Array.from(root.querySelectorAll(`${sel} .msg`)).map((e) => e.textContent?.trim());
    expect(text('[aria-live="polite"]')).toEqual(['Saved', 'Deleted']);
    expect(text('[role="alert"]')).toHaveLength(1);
    // Toasts are not regions of their own.
    expect(root.querySelectorAll('.toast[role]')).toHaveLength(0);
  });

  it('runs the action and dismisses the toast', () => {
    const { fixture, root } = render();
    const run = vi.fn();
    TestBed.inject(ToastService).success('Booked', { label: 'Undo', run });
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.act')!.click();
    fixture.detectChanges();
    expect(run).toHaveBeenCalledOnce();
    expect(root.querySelectorAll('.toast')).toHaveLength(0);
  });
});
