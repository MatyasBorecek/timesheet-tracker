import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LogoComponent } from '../../shared/ui/logo.component';

/** Left-hand brand panel of the auth screens: telemetry grid, "96×15" mega mark and the quarter-hour bars. */
@Component({
  selector: 'app-auth-brand',
  imports: [LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'auth-brand' },
  template: `
    <div class="telemetry" aria-hidden="true"></div>
    <span class="logo" role="img" aria-label="Stint"><app-logo [size]="32" /></span>
    <div>
      <div class="mega display" aria-hidden="true">96<span class="o">×</span>15</div>
      <p class="tag">Every quarter hour, accounted for.</p>
    </div>
    <div class="steps" aria-hidden="true">
      @for (n of bars; track n) {
        <i [style.--n]="n"></i>
      }
    </div>
  `,
})
export class AuthBrandComponent {
  protected readonly bars = Array.from({ length: 14 }, (_, i) => i + 1);
}
