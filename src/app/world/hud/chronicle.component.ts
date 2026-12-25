import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HudOptionsStore } from '../hud-options';
import { SymbolDirective } from '../ui/symbol.directive';
import { ClockPipe } from '../ui/time-pipes';
import { EVENT_KINDS, WorldStore } from '../world-store';

/** What has just happened, of the kinds the observer cares about. */
@Component({
  selector: 'app-chronicle',
  imports: [ClockPipe, RouterLink, SymbolDirective],
  template: `
    <section class="aw-panel aw-feed" aria-label="Chronicle">
      <h2><a routerLink="/stats/chronicle" title="Search everything that ever happened">Chronicle</a></h2>
      <ol>
        @for (e of shown(); track e.id) {
          <li [style.--c]="e.color">
            <span class="material-symbols-outlined">{{ kinds[e.kind].icon }}</span>
            <p>
              {{ e.text }}
              <small>{{ e.realm ? e.realm + ' · ' : '' }}{{ e.time | clock }}</small>
            </p>
          </li>
        }
      </ol>
    </section>
  `,
  styles: `
    a {
      color: inherit;
      text-decoration: none;
      &:hover {
        color: #fff;
      }
      &:focus-visible {
        outline: 2px solid #6fe2ff;
      }
    }
  `,
})
export class ChronicleComponent {
  private readonly store = inject(WorldStore);
  private readonly options = inject(HudOptionsStore).options;
  protected readonly kinds = EVENT_KINDS;
  protected readonly shown = computed(() => {
    const { kinds, lines } = this.options();
    return this.store
      .events()
      .filter((e) => kinds[e.kind])
      .slice(0, lines);
  });
}
