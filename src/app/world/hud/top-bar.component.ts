import { DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ClockPipe } from '../ui/time-pipes';
import { HudOptionsStore } from '../hud-options';
import { WorldStore } from '../world-store';

/** Universe time, the headline numbers, and how the realms are shared out. */
@Component({
  selector: 'app-top-bar',
  imports: [ClockPipe, DecimalPipe, RouterLink],
  template: `
    <div class="aw-brand">
      <b>AETHERFALL</b>
      <span>Observer · universe time {{ store.simTime() | clock }}</span>
    </div>
    @if (options().stats && store.counts(); as c) {
      <ul class="aw-stats">
        <li><b>{{ c.wielders }}</b><span>Wielders</span></li>
        <li><b>{{ c.citizens }}</b><span>Citizens</span></li>
        <li [class.aw-alert]="c.hollow > 0"><b>{{ c.hollow }}</b><span>Hollow</span></li>
        <li><b>{{ c.rifts | number }}</b><span>Rifts</span></li>
        <li><b>{{ c.defeated | number }}</b><span>Purged</span></li>
      </ul>
    }
    @if (options().power && power().length) {
      <a class="aw-power" routerLink="/stats/factions" title="Realms held by each faction. Open the statistics.">
        @for (p of power(); track p.name) {
          <i [style.flex-grow]="p.n" [style.--c]="p.css" [title]="p.name + ': ' + p.n + (p.n === 1 ? ' realm' : ' realms')">{{ p.n }}</i>
        }
        <span>Realms held</span>
      </a>
    }
  `,
  styles: `
    .aw-power {
      display: flex;
      flex-wrap: wrap;
      gap: 2px;
      width: 170px;
      color: inherit;
      text-decoration: none;
      pointer-events: auto;
      i {
        flex: 1 1 0;
        padding: 3px 0 2px;
        text-align: center;
        font: 500 11px/1 'Roboto', sans-serif;
        color: #0a0e19;
        text-shadow: none;
        background: var(--c);
        border-radius: 2px;
      }
      span {
        flex: 0 0 100%;
        padding-top: 3px;
        text-align: center;
        font-size: 9px;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.72);
      }
      &:focus-visible {
        outline: 2px solid #6fe2ff;
        outline-offset: 3px;
      }
    }
  `,
  host: { class: 'aw-top', role: 'region', 'aria-label': 'Universe' },
})
export class TopBarComponent {
  protected readonly store = inject(WorldStore);
  protected readonly options = inject(HudOptionsStore).options;
  protected readonly power = computed(() => {
    const by = new Map<string, { name: string; css: string; n: number }>();
    for (const { holder } of this.store.realms()) {
      if (!holder) continue;
      const f = by.get(holder.name);
      if (f) f.n++;
      else by.set(holder.name, { name: holder.name, css: holder.css, n: 1 });
    }
    // By name, so that a faction keeps its place as its fortunes change.
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
}
