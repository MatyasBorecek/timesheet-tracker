import { Injectable, signal } from '@angular/core';

/** Screen-reader announcements through one polite live region rendered by the shell. */
@Injectable({ providedIn: 'root' })
export class Announcer {
  private readonly text = signal('');
  private handle: ReturnType<typeof setTimeout> | null = null;

  readonly message = this.text.asReadonly();

  /** Clears then sets the text so repeating the same message is announced again. */
  say(message: string): void {
    this.text.set('');
    if (this.handle) clearTimeout(this.handle);
    this.handle = setTimeout(() => {
      this.handle = null;
      this.text.set(message);
    }, 30);
  }
}
