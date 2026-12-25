import { DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { SymbolDirective } from '../../world/ui/symbol.directive';
import { WorldStore } from '../../world/world-store';
import { factionName } from '../look';
import { NewsListComponent } from '../news-list.component';
import { StatsApi } from '../stats-api';

@Component({
  imports: [DecimalPipe, NewsListComponent, RouterLink, SymbolDirective, TitleCasePipe],
  template: `
    <p class="crumb"><a routerLink="/stats/people">People</a></p>
    <h1>{{ name() }}</h1>
    @if (person(); as p) {
      <p class="lead">{{ p.race === 'halfelf' ? 'Half-elf' : (p.race | titlecase) }} · {{ p.role }} · {{ p.faction ? faction(p.faction) : 'Of no faction' }}. {{ p.bio }}</p>
      <p class="lead">Home: <a [routerLink]="['/stats/realms', p.homeId]">{{ p.home }}</a>. Now in <a [routerLink]="['/stats/realms', p.realmId]">{{ p.realm }}</a>.</p>
      @if (world.live()) {
        <p><button type="button" class="action" (click)="follow()"><span class="material-symbols-outlined">person_pin_circle</span>Follow in the world</button></p>
      }
      <ul class="tiles">
        <li><b>{{ p.score | number }}</b><span>renown{{ rank() ? ', number ' + rank() + ' of all fighters' : '' }}</span></li>
        <li><b>{{ p.wins | number }}</b><span>spars won</span></li>
        <li><b>{{ p.losses | number }}</b><span>losses</span></li>
        <li><b>{{ p.purged | number }}</b><span>Hollow purged</span></li>
        <li><b>{{ p.journeys | number }}</b><span>journeys</span></li>
      </ul>
    } @else if (api.people.value()) {
      <p class="lead">Nobody of this name is alive now. What the chronicle remembers is below.</p>
    }
    <section>
      <h2>In the chronicle</h2>
      @if (news.value(); as n) {
        @if (n.total) {
          <app-news-list height="420px" [events]="n.events" />
          @if (n.total > n.events.length) {
            <p class="lead">The newest {{ n.events.length }} of {{ n.total | number }}.</p>
          }
        } @else {
          <p class="lead">Not mentioned yet.</p>
        }
      }
    </section>
  `,
})
export class PersonPage {
  /** From the address. */
  readonly name = input.required<string>();
  protected readonly api = inject(StatsApi);
  protected readonly world = inject(WorldStore);
  private readonly router = inject(Router);
  protected readonly faction = factionName;
  protected readonly news = this.api.chronicle(() => ({ q: this.name() }));
  protected readonly person = computed(() => this.api.people.value()?.find((p) => p.name === this.name()));
  protected readonly rank = computed(() => {
    const p = this.person();
    return p && p.kind !== 'citizen' ? 1 + this.api.people.value()!.filter((q) => q.kind !== 'citizen' && q.score > p.score).length : 0;
  });

  protected follow(): void {
    if (this.world.followName(this.name())) void this.router.navigate(['/']);
  }
}
