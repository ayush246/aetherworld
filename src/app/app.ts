import { Location } from '@angular/common';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { isActive, Router, RouterOutlet } from '@angular/router';
import { WorldComponent } from './world/world.component';

/**
 * The world, with pages laid over it. The world is built when it is first looked at and then goes
 * on behind the pages; opening a page directly (say, on a second screen) doesn't start another one,
 * which would save over the first.
 */
@Component({
  imports: [RouterOutlet, WorldComponent],
  selector: 'app-root',
  template: `
    @if (wanted()) {
      <app-world [covered]="onPage()" [inert]="onPage()" />
    }
    <router-outlet />
  `,
  // Out of sight, the HUD is neither laid out nor animated. Its size stays, for the world to come back
  // to. (The pages keep the screen at an even pace themselves; see the statistics shell.)
  styles: `
    app-world[inert] {
      visibility: hidden;
      content-visibility: hidden;
    }
  `,
})
export class App {
  private readonly router = inject(Router);
  /** Before the router has settled, the address bar has to do. */
  private readonly openedOnPage = /^\/stats(\/|\?|$)/.test(inject(Location).path());
  private readonly pageActive = isActive('/stats', this.router, { queryParams: 'ignored' });
  protected readonly onPage = computed(() => (this.router.lastSuccessfulNavigation() ? this.pageActive() : this.openedOnPage));
  protected readonly wanted = linkedSignal<boolean, boolean>({ source: () => !this.onPage(), computation: (now, before) => now || !!before?.value });
}
