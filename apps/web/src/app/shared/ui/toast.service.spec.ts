import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let toasts: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = TestBed.inject(ToastService);
  });

  afterEach(() => vi.useRealTimers());

  it('shows a toast and hides it after the ttl', () => {
    toasts.show('Saved');
    expect(toasts.toasts().map((t) => t.message)).toEqual(['Saved']);
    vi.advanceTimersByTime(4999);
    expect(toasts.toasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts.toasts()).toHaveLength(0);
  });

  it('keeps at most three toasts', () => {
    ['a', 'b', 'c', 'd'].forEach((m) => toasts.show(m));
    expect(toasts.toasts().map((t) => t.message)).toEqual(['b', 'c', 'd']);
  });

  it('pauses while hovered and resumes with a minimum time left', () => {
    const id = toasts.show('Hover me');
    vi.advanceTimersByTime(4900);
    toasts.pause(id);
    vi.advanceTimersByTime(10_000);
    expect(toasts.toasts()).toHaveLength(1);
    toasts.resume(id);
    vi.advanceTimersByTime(1199);
    expect(toasts.toasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts.toasts()).toHaveLength(0);
  });

  it('runs the action once and closes the toast', () => {
    const run = vi.fn();
    const id = toasts.success('Painted', { label: 'Undo', run });
    toasts.act(id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts.toasts()).toHaveLength(0);
  });

  it('renders API errors with their user message as a "bad" toast', () => {
    toasts.error(new ApiError('ENTRY_OVERLAP', 409, 'Overlaps another entry'));
    const [toast] = toasts.toasts();
    expect(toast.kind).toBe('bad');
    expect(toast.message).toBe(
      new ApiError('ENTRY_OVERLAP', 409, 'Overlaps another entry').userMessage,
    );
  });

  it('keeps sticky toasts until dismissed', () => {
    const id = toasts.show('Sticky', { ttl: 0 });
    vi.advanceTimersByTime(60_000);
    expect(toasts.toasts()).toHaveLength(1);
    toasts.dismiss(id);
    expect(toasts.toasts()).toHaveLength(0);
  });
});
