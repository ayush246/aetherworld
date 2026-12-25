import { Component, inject } from '@angular/core';
import { RANGES, StatsApi } from './stats-api';

/** How far back the charts go, in universe time. The choice carries over from page to page. Further filters go inside. */
@Component({
  selector: 'app-range-picker',
  template: `
    <div class="filters">
      <div class="ranges" role="group" aria-label="Universe time shown">
        @for (r of ranges; track r.hours) {
          <button type="button" [attr.aria-pressed]="api.hours() === r.hours" (click)="api.hours.set(r.hours)">{{ r.label }}</button>
        }
      </div>
      <ng-content />
    </div>
  `,
})
export class RangePickerComponent {
  protected readonly api = inject(StatsApi);
  protected readonly ranges = RANGES;
}
