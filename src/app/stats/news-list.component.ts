import { ScrollingModule } from '@angular/cdk/scrolling';
import { Component, input, output } from '@angular/core';
import type { ChronicleEvent } from '../../shared/stats';
import { SymbolDirective } from '../world/ui/symbol.directive';
import { ClockPipe } from '../world/ui/time-pipes';
import { EVENT_KINDS } from '../world/world-store';

const ROW = 36;

/** Lines of the chronicle, newest first. Only those in sight exist on the page, however many there are. */
@Component({
  selector: 'app-news-list',
  imports: [ClockPipe, ScrollingModule, SymbolDirective],
  template: `
    <cdk-virtual-scroll-viewport class="news" itemSize="${ROW}" [style.height]="height()" (scrolledIndexChange)="scrolled($event)" role="list" tabindex="0" aria-label="Events, newest first">
      <li *cdkVirtualFor="let e of events(); trackBy: byId" role="listitem" [style.--c]="e.color">
        <span class="material-symbols-outlined" [title]="kinds[e.kind].label">{{ kinds[e.kind].icon }}</span>
        <p [title]="e.text">{{ e.text }}</p>
        <small>{{ e.realm ? e.realm + ' · ' : '' }}{{ e.time | clock }}</small>
      </li>
    </cdk-virtual-scroll-viewport>
  `,
})
export class NewsListComponent {
  readonly events = input.required<ChronicleEvent[]>();
  readonly height = input('420px');
  /** The end is coming into sight. */
  readonly end = output<void>();
  protected readonly kinds = EVENT_KINDS;
  protected readonly byId = (_: number, e: ChronicleEvent) => e.id;

  protected scrolled(first: number): void {
    if (first > this.events().length - 60) this.end.emit();
  }
}
