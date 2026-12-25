import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RESOURCES } from '../../../shared/stats';
import { factionColor, factionName } from '../look';
import { StatsApi } from '../stats-api';

@Component({
  imports: [RouterLink],
  template: `
    <h1>Realms</h1>
    <p class="lead">Who is where, and what each tribe has put by.</p>
    <section class="table">
      <table class="list">
        <thead>
          <tr>
            <th scope="col">Realm</th><th scope="col">Held by</th><th scope="col" class="n">Wielders</th><th scope="col" class="n">Citizens</th>
            @for (r of resources; track r) {
              <th scope="col" class="n">{{ r }}</th>
            }
            <th scope="col" class="n">Towers</th><th scope="col" class="n">Creations</th><th scope="col" class="n">Animals</th>
          </tr>
        </thead>
        <tbody>
          @for (r of realms(); track r.id) {
            <tr>
              <td><a [routerLink]="['/stats/realms', r.id]">{{ r.name }}</a></td>
              <td><i class="key" [style.--c]="color(r.holder)"></i>{{ r.holder ? name(r.holder) : 'Nobody' }}</td>
              <td class="n">{{ r.wielders }}</td>
              <td class="n">{{ r.citizens }}</td>
              @for (v of resources; track v; let i = $index) {
                <td class="n">{{ r.stores[i] ?? 0 }}</td>
              }
              <td class="n">{{ r.towers }}</td>
              <td class="n">{{ r.works }}</td>
              <td class="n">{{ r.animals }}</td>
            </tr>
          }
        </tbody>
      </table>
    </section>
  `,
})
export class RealmsPage {
  private readonly api = inject(StatsApi);
  protected readonly resources = RESOURCES;
  protected readonly color = factionColor;
  protected readonly name = factionName;
  protected readonly realms = computed(() => this.api.summary.value()?.realms ?? []);
}
