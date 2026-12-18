import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The Stint mark: three quarter-hour bars climbing. Decorative; the link around it carries the name. */
@Component({
  selector: 'app-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="15" width="6" height="10" rx="1.5" fill="var(--st-accent)" opacity=".55" />
      <rect x="11" y="9" width="6" height="16" rx="1.5" fill="var(--st-accent)" opacity=".8" />
      <rect x="19" y="3" width="6" height="22" rx="1.5" fill="var(--st-accent)" />
    </svg>
    @if (word()) {
      <span class="word">STINT</span>
    }
  `,
})
export class LogoComponent {
  readonly size = input(28);
  readonly word = input(true);
}
