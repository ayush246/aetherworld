import { DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import type { PersonStat } from '../../../shared/stats';
import { FACTION_CHART, factionColor, factionName } from '../look';
import { StatsApi, type PeopleSort } from '../stats-api';

@Component({
  imports: [DecimalPipe, FormField, RouterLink, TitleCasePipe],
  template: `
    <h1>People</h1>
    <p class="lead">Everyone alive in the universe, with what they have done so far.</p>
    <form class="filters" (submit)="$event.preventDefault()">
      <input type="search" placeholder="Name, role or realm" aria-label="Search people" [formField]="f.q" />
      <select aria-label="Kind" [formField]="f.kind">
        <option value="">Everyone</option>
        <option value="wielder">Wielders</option>
        <option value="mentor">Grandmasters</option>
        <option value="citizen">Citizens</option>
      </select>
      <select aria-label="Race" [formField]="f.race">
        <option value="">All races</option>
        @for (r of races(); track r) {
          <option [value]="r">{{ r === 'halfelf' ? 'Half-elf' : (r | titlecase) }}</option>
        }
      </select>
      <select aria-label="Faction" [formField]="f.faction">
        <option value="">All factions</option>
        @for (x of factions; track x.id) {
          <option [value]="x.id">{{ x.name }}</option>
        }
      </select>
      <span class="count" role="status">{{ shown().length | number }} of {{ api.people.value()?.length ?? 0 | number }}</span>
    </form>
    <div class="table">
      <table class="list">
        <thead>
          <tr>
            @for (c of columns; track c.key) {
              <th scope="col" [class.n]="c.num" [attr.aria-sort]="view().sort !== c.key ? null : view().desc ? 'descending' : 'ascending'">
                <button type="button" (click)="sort(c.key, !!c.num)">{{ c.label }}</button>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (p of shown(); track p.name + p.homeId) {
            <tr>
              <td><a [routerLink]="['/stats/people', p.name]">{{ p.name }}</a></td>
              <td>{{ p.role }} <small>{{ p.race === 'halfelf' ? 'Half-elf' : (p.race | titlecase) }}</small></td>
              <td><i class="key" [style.--c]="color(p.faction)"></i>{{ name(p.faction) }}</td>
              <td>{{ p.realm }}</td>
              <td class="n">{{ p.score | number }}</td>
              <td class="n">{{ p.wins | number }}</td>
              <td class="n">{{ p.losses | number }}</td>
              <td class="n">{{ p.purged | number }}</td>
              <td class="n">{{ p.journeys | number }}</td>
            </tr>
          } @empty {
            <tr><td colspan="9">Nobody matches. Try fewer filters.</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
  // Rows out of sight are not laid out until they are scrolled to.
  styles: `
    tbody tr {
      content-visibility: auto;
    }
  `,
})
export class PeoplePage {
  protected readonly api = inject(StatsApi);
  protected readonly view = this.api.peopleView;
  protected readonly f = form(this.view);
  protected readonly factions = FACTION_CHART;
  protected readonly color = factionColor;
  protected readonly name = factionName;
  protected readonly columns: { key: PeopleSort; label: string; num?: true }[] = [
    { key: 'name', label: 'Name' },
    { key: 'role', label: 'Role' },
    { key: 'faction', label: 'Faction' },
    { key: 'realm', label: 'Now in' },
    { key: 'score', label: 'Renown', num: true },
    { key: 'wins', label: 'Spars won', num: true },
    { key: 'losses', label: 'Losses', num: true },
    { key: 'purged', label: 'Purged', num: true },
    { key: 'journeys', label: 'Journeys', num: true },
  ];
  protected readonly races = computed(() => [...new Set((this.api.people.value() ?? []).map((p) => p.race))].sort());

  protected readonly shown = computed(() => {
    const { q, kind, race, faction, sort, desc } = this.view();
    const text = q.trim().toLowerCase();
    const by = (p: PersonStat) => p[sort] ?? '';
    return (this.api.people.value() ?? [])
      .filter((p) => (!kind || p.kind === kind) && (!race || p.race === race) && (!faction || p.faction === faction) && (!text || `${p.name} ${p.role} ${p.realm} ${p.race}`.toLowerCase().includes(text)))
      .sort((a, b) => {
        const [x, y] = [by(a), by(b)];
        const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return (desc ? -d : d) || a.name.localeCompare(b.name);
      });
  });

  /** Again on the same column turns the order around. Numbers start with the biggest. */
  protected sort(key: PeopleSort, num: boolean): void {
    this.view.update((v) => ({ ...v, sort: key, desc: v.sort === key ? !v.desc : num }));
  }
}
