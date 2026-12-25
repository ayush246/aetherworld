import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { debounce, form, FormField } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import type { ChronicleEvent, ChroniclePage as Page } from '../../../shared/stats';
import { EVENT_KINDS } from '../../world/world-store';
import { NewsListComponent } from '../news-list.component';
import { StatsApi } from '../stats-api';

@Component({
  imports: [DecimalPipe, FormField, NewsListComponent],
  template: `
    <h1>Chronicle</h1>
    <p class="lead">Everything that has made the news since records began. New lines arrive as the universe is saved.</p>
    <form class="filters" (submit)="$event.preventDefault()">
      <input type="search" placeholder="A name, a ship, “storming”…" aria-label="Search the chronicle" [formField]="f.q" />
      <select aria-label="Kind of event" [formField]="f.kind">
        <option value="">All kinds</option>
        @for (k of kinds; track k[0]) {
          <option [value]="k[0]">{{ k[1].label }}</option>
        }
      </select>
      <select aria-label="Realm" [formField]="f.realm">
        <option value="">All realms</option>
        @for (r of api.summary.value()?.realms; track r.id) {
          <option [value]="r.name">{{ r.name }}</option>
        }
      </select>
      <span class="count" role="status">{{ first.value()?.total ?? 0 | number }} events</span>
    </form>
    @if (first.error(); as e) {
      <p class="notice" role="alert">{{ e }}</p>
    } @else if (first.value()?.total === 0) {
      <p class="notice">Nothing matches.</p>
    } @else {
      <app-news-list height="calc(100vh - 290px)" [events]="events()" (end)="more()" />
    }
  `,
})
export class ChroniclePage {
  protected readonly api = inject(StatsApi);
  private readonly http = inject(HttpClient);
  protected readonly kinds = Object.entries(EVENT_KINDS);
  private readonly filter = signal({ q: '', kind: '', realm: '' });
  protected readonly f = form(this.filter, (p) => debounce(p.q, 250));
  protected readonly first = this.api.chronicle(() => this.filter());

  /** Lines fetched from further back. Another filter starts over. */
  private readonly older = linkedSignal<object, ChronicleEvent[]>({ source: this.filter, computation: () => [] });
  /** The two overlap when news has pushed lines off the first page, or leave a hole that `more` started above. */
  protected readonly events = computed(() => {
    const first = this.first.value()?.events ?? [];
    const last = first.at(-1);
    return last ? [...first, ...this.older().filter((e) => e.time < last.time || (e.time === last.time && e.id < last.id))] : first;
  });
  private busy = false;

  protected async more(): Promise<void> {
    const last = this.events().at(-1);
    if (this.busy || !last || this.events().length >= (this.first.value()?.total ?? 0)) return;
    this.busy = true;
    const filter = this.filter();
    try {
      const page = await firstValueFrom(this.http.get<Page>('/api/stats/chronicle', { params: { ...filter, time: last.time, id: last.id } }));
      // Typed something else meanwhile: these are no longer wanted.
      if (filter === this.filter()) this.older.update((o) => [...o, ...page.events]);
    } catch {
      // Scrolling again tries again.
    } finally {
      this.busy = false;
    }
  }
}
