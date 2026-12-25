import { DatePipe } from '@angular/common';
import { Component, inject, ViewEncapsulation } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SymbolDirective } from '../world/ui/symbol.directive';
import { StatsApi } from './stats-api';

/** Frame of the statistics pages. Its stylesheet is shared by the pages inside. */
@Component({
  selector: 'app-stats',
  imports: [DatePipe, RouterLink, RouterLinkActive, RouterOutlet, SymbolDirective],
  providers: [StatsApi],
  template: `
    <header>
      <a class="back" routerLink="/" title="Back to the world (Esc)"><span class="material-symbols-outlined">arrow_back</span>World</a>
      <nav aria-label="Statistics">
        @for (p of pages; track p.path) {
          <a [routerLink]="p.path" routerLinkActive="on" ariaCurrentWhenActive="page" [routerLinkActiveOptions]="{ exact: p.path === '/stats' }"><span class="material-symbols-outlined">{{ p.icon }}</span>{{ p.label }}</a>
        }
      </nav>
      <p class="fresh" [class.off]="!api.connected()">
        <i></i>
        @if (!api.connected()) {
          Not connected
        } @else if (api.summary.value(); as s) {
          Saved {{ s.savedAt | date: 'HH:mm:ss' }}
        }
      </p>
    </header>
    <main>
      @if (api.summary.error(); as e) {
        <p class="notice" role="alert">{{ e }}</p>
      }
      <router-outlet />
    </main>
  `,
  styleUrl: './stats-shell.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class StatsShellComponent {
  protected readonly api = inject(StatsApi);
  protected readonly pages = [
    { path: '/stats', label: 'Overview', icon: 'monitoring' },
    { path: '/stats/people', label: 'People', icon: 'group' },
    { path: '/stats/factions', label: 'Factions', icon: 'flag' },
    { path: '/stats/realms', label: 'Realms', icon: 'landscape' },
    { path: '/stats/wildlife', label: 'Wildlife', icon: 'pets' },
    { path: '/stats/learning', label: 'Learning', icon: 'psychology' },
    { path: '/stats/chronicle', label: 'Chronicle', icon: 'history_edu' },
  ];
}
