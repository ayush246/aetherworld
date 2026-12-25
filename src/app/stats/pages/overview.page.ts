import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DurationPipe } from '../../world/ui/time-pipes';
import { perMinute } from '../chart-math';
import { HeldChartComponent } from '../held-chart.component';
import { ONE } from '../look';
import { NewsListComponent } from '../news-list.component';
import { RangePickerComponent } from '../range-picker.component';
import { StatsApi } from '../stats-api';
import { TimeChartComponent } from '../time-chart.component';

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

@Component({
  imports: [DatePipe, DecimalPipe, DurationPipe, HeldChartComponent, NewsListComponent, RangePickerComponent, RouterLink, TimeChartComponent],
  template: `
    <h1>The universe so far</h1>
    @if (api.summary.value(); as s) {
      <p class="lead">{{ s.simTime | duration }} of universe time have passed.</p>
      <ul class="tiles">
        <li><b>{{ s.now.wielders + s.now.citizens | number }}</b><span>people, {{ s.now.wielders }} of them wielders</span></li>
        <li><b>{{ s.now.purged | number }}</b><span>Hollow purged</span></li>
        <li><b>{{ s.now.rifts | number }}</b><span>rifts opened</span></li>
        <li><b>{{ s.now.spars | number }}</b><span>spars won</span></li>
        <li><b>{{ animals() | number }}</b><span>animals roaming</span></li>
        <li><b>{{ s.now.wars }}</b><span>{{ s.now.wars === 1 ? 'war' : 'wars' }} going on</span></li>
        <li><b>{{ s.now.hoard | number }}</b><span>in the pirates’ hoard</span></li>
      </ul>
    }
    <app-range-picker />
    <div class="grid">
      <app-held-chart />
      <app-time-chart title="Hollow purged per minute" [times]="api.times()" [series]="purged()" />
      <app-time-chart title="Animals in all realms" [times]="api.times()" [series]="wild()" />
      <app-time-chart title="Food stored by all tribes" [times]="api.times()" [series]="food()" />
    </div>
    <div class="grid">
      <section>
        <h2>Strongest fighters</h2>
        <ol class="bars">
          @for (p of best(); track p.name) {
            <li>
              <a [routerLink]="['/stats/people', p.name]">{{ p.name }}</a>
              <div class="bar" [style.width.%]="(p.score / best()[0].score) * 100" [title]="p.wins + ' spars won, ' + p.purged + ' Hollow purged'"></div>
              <b>{{ p.score }}</b>
            </li>
          }
        </ol>
        <p class="lead">Renown: two points for each spar won, one for every four Hollow purged.</p>
      </section>
      <section>
        <h2><a routerLink="/stats/chronicle">Latest news</a></h2>
        <app-news-list height="360px" [events]="news.value()?.events ?? []" />
      </section>
    </div>
    @if (api.server.value(); as v) {
      <section>
        <h2>Server</h2>
        <p class="lead">
          Node {{ v.node }}, up {{ v.uptime | duration }}, using {{ v.memory / 1048576 | number: '1.0-0' }} MB. The save is {{ v.saveBytes / 1024 | number: '1.0-0' }} KB; its history holds
          {{ v.samples | number }} readings and {{ v.events | number }} events in {{ v.historyBytes / 1024 | number: '1.0-0' }} KB.
          {{ v.backupAt ? 'Last spare copy of the save: ' + (v.backupAt | date: 'd MMM, HH:mm') + '.' : 'No spare copy of the save yet.' }}
        </p>
      </section>
    }
  `,
})
export class OverviewPage {
  protected readonly api = inject(StatsApi);
  protected readonly news = this.api.chronicle(() => ({}));
  protected readonly animals = computed(() => Object.values(this.api.summary.value()?.now.wild ?? {}).reduce((a, w) => a + sum(w), 0));
  protected readonly best = computed(() => (this.api.people.value() ?? []).filter((p) => p.kind !== 'citizen' && p.score > 0).sort((a, b) => b.score - a.score).slice(0, 10));

  protected readonly purged = computed(() => this.one('Hollow', perMinute(this.api.times(), this.api.samples().map((s) => s.purged))));
  protected readonly wild = computed(() => this.one('animals', this.api.samples().map((s) => Object.values(s.wild).reduce((a, w) => a + sum(w), 0))));
  protected readonly food = computed(() => this.one('food', this.api.samples().map((s) => Object.values(s.stores).reduce((a, v) => a + (v[0] ?? 0), 0))));

  private one(label: string, values: number[]) {
    return [{ key: label, label, color: ONE, values }];
  }
}
