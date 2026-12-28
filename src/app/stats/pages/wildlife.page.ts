import { Component, computed, inject, signal } from '@angular/core';
import { faunaOf, SPECIES, SPECIES_IDS } from '../../world/engine/nature/ecology';
import { ONE } from '../look';
import { RangePickerComponent } from '../range-picker.component';
import { StatsApi } from '../stats-api';
import { TimeChartComponent } from '../time-chart.component';

@Component({
  imports: [RangePickerComponent, TimeChartComponent],
  template: `
    <h1>Wildlife</h1>
    <p class="lead">Grazers multiply until the grass or the hunters stop them; hunters multiply until their prey runs out. Watch the hunters’ numbers follow those of their prey.</p>
    <app-range-picker>
      <select aria-label="Realm" (change)="realm.set($any($event.target).value)">
        <option value="">All realms together</option>
        @for (r of api.summary.value()?.realms; track r.id) {
          <option [value]="r.id">{{ r.name }}</option>
        }
      </select>
    </app-range-picker>
    <div class="grid three">
      @for (c of charts(); track c.key) {
        <app-time-chart [title]="c.label" [note]="c.note" [height]="160" [times]="api.times()" [series]="[c]" />
      }
    </div>
  `,
})
export class WildlifePage {
  protected readonly api = inject(StatsApi);
  protected readonly realm = signal('');
  protected readonly charts = computed(() => {
    const realm = this.realm();
    return (realm ? faunaOf(realm) : SPECIES_IDS).map((id) => {
      const k = SPECIES[id];
      const eats = [...k.prey.map((p) => SPECIES[p].plural), ...(k.grazes ? ['whatever grows'] : []), ...(k.berries ? ['berries'] : []), ...(k.carrion ? ['carrion'] : [])];
      return {
        key: id,
        label: k.plural[0].toUpperCase() + k.plural.slice(1),
        note: `Eat ${new Intl.ListFormat('en').format(eats)}`,
        color: ONE,
        values: this.api.samples().map((s) => (realm ? (s.wild[realm]?.[id] ?? 0) : Object.values(s.wild).reduce((a, w) => a + (w[id] ?? 0), 0))),
      };
    });
  });
}
