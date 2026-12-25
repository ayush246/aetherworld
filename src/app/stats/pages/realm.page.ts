import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { RESOURCES } from '../../../shared/stats';
import { SymbolDirective } from '../../world/ui/symbol.directive';
import { WorldStore } from '../../world/world-store';
import { factionName, ONE } from '../look';
import { NewsListComponent } from '../news-list.component';
import { RangePickerComponent } from '../range-picker.component';
import { StatsApi } from '../stats-api';
import { TimeChartComponent } from '../time-chart.component';

@Component({
  imports: [NewsListComponent, RangePickerComponent, RouterLink, SymbolDirective, TimeChartComponent],
  template: `
    <p class="crumb"><a routerLink="/stats/realms">Realms</a></p>
    @if (realm(); as r) {
      <h1>{{ r.name }}</h1>
      <p class="lead">{{ r.holder ? 'Held by the ' + name(r.holder) : 'Belongs to nobody' }}. {{ r.wielders }} wielders and {{ r.citizens }} citizens are here now, among {{ r.animals }} animals.</p>
      @if (world.live()) {
        <p><button type="button" class="action" (click)="fly()"><span class="material-symbols-outlined">location_on</span>Fly there</button></p>
      }
      <app-range-picker />
      <div class="grid three">
        <app-time-chart title="People here" [height]="150" [times]="api.times()" [series]="people()" />
        @for (c of stores(); track c.key) {
          <app-time-chart [title]="c.label + ' in store'" [height]="150" [times]="api.times()" [series]="[c]" />
        }
      </div>
      <section>
        <h2>What happened here</h2>
        <app-news-list [events]="news.value()?.events ?? []" />
      </section>
    } @else if (api.summary.value()) {
      <h1>No such realm</h1>
    }
  `,
})
export class RealmPage {
  readonly id = input.required<string>();
  protected readonly api = inject(StatsApi);
  protected readonly world = inject(WorldStore);
  private readonly router = inject(Router);
  protected readonly name = factionName;
  protected readonly realm = computed(() => this.api.summary.value()?.realms.find((r) => r.id === this.id()));
  protected readonly news = this.api.chronicle(() => ({ realm: this.realm()?.name ?? '-' }));
  protected readonly people = computed(() => [{ key: 'people', label: 'people', color: ONE, values: this.api.samples().map((s) => s.pop[this.id()] ?? 0) }]);
  protected readonly stores = computed(() => RESOURCES.map((label, i) => ({ key: label, label, color: ONE, values: this.api.samples().map((s) => s.stores[this.id()]?.[i] ?? 0) })));

  protected fly(): void {
    this.world.focusRealm(this.id());
    void this.router.navigate(['/']);
  }
}
