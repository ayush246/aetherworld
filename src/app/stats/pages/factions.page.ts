import { DecimalPipe, PercentPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SymbolDirective } from '../../world/ui/symbol.directive';
import { HeldChartComponent } from '../held-chart.component';
import { factionColor, factionName } from '../look';
import { RangePickerComponent } from '../range-picker.component';
import { StatsApi } from '../stats-api';

@Component({
  imports: [DecimalPipe, HeldChartComponent, PercentPipe, RangePickerComponent, RouterLink, SymbolDirective],
  template: `
    <h1>Factions</h1>
    <p class="lead">Five powers share ten realms. The Nexus belongs to nobody, nor do the realms under the sea, under the ground and above the clouds. A realm changes hands when it is stormed, or when it revolts against whoever took it.</p>
    <app-range-picker />
    <app-held-chart />
    @if (api.summary.value(); as s) {
      <section class="table">
        <h2>Strength</h2>
        <table class="list">
          <thead>
            <tr><th scope="col">Faction</th><th scope="col">Realms</th><th scope="col" class="n">People</th><th scope="col" class="n">Wielders</th><th scope="col" class="n">Hollow purged</th></tr>
          </thead>
          <tbody>
            @for (f of s.factions; track f.id) {
              <tr>
                <td><i class="key" [style.--c]="color(f.id)"></i>{{ f.name }}<br /><small>{{ f.motto }}</small></td>
                <td>
                  @for (r of f.realms; track r.id) {
                    <a [routerLink]="['/stats/realms', r.id]">{{ r.name }}</a>@if (r.taken) { <small> taken, {{ r.unrest | percent }} unrest</small> }@if (!$last) {, }
                  } @empty {
                    None
                  }
                </td>
                <td class="n">{{ f.people }}</td>
                <td class="n">{{ f.wielders }}</td>
                <td class="n">{{ f.purged | number }}</td>
              </tr>
            }
          </tbody>
        </table>
      </section>
      <section>
        <h2>Tension</h2>
        <ol class="bars">
          @for (x of fronts(); track x.a + x.b) {
            <li>
              <span>{{ name(x.a) }}<br /><small>and {{ name(x.b) }}</small></span>
              <div class="bar" [style.width.%]="x.tension * 100"></div>
              <b>{{ x.tension | percent }}</b>
              @if (x.war) {
                <small class="state"><span class="material-symbols-outlined">swords</span>At war, {{ x.weary | percent }} worn out</small>
              } @else if (x.truce) {
                <small class="state"><span class="material-symbols-outlined">handshake</span>Truce</small>
              }
            </li>
          }
        </ol>
      </section>
    }
  `,
  styles: `
    .state {
      grid-column: 2;
      display: flex;
      align-items: center;
      gap: 5px;
      margin-top: -6px;
    }
    .state .material-symbols-outlined {
      font-size: 15px;
    }
  `,
})
export class FactionsPage {
  protected readonly api = inject(StatsApi);
  protected readonly color = factionColor;
  protected readonly name = factionName;
  protected readonly fronts = computed(() => (this.api.summary.value()?.fronts ?? []).toSorted((a, b) => Number(b.war) - Number(a.war) || b.tension - a.tension));
}
