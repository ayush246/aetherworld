import { Component, computed, inject, signal } from '@angular/core';
import { SymbolDirective } from '../ui/symbol.directive';
import { WorldStore } from '../world-store';

/**
 * Every realm: who holds it, how many live there and whether it is under attack. Below the list,
 * the stores and affairs of the one pointed at, or else of the one on screen.
 */
@Component({ selector: 'app-realm-list', imports: [SymbolDirective], templateUrl: './realm-list.component.html' })
export class RealmListComponent {
  protected readonly store = inject(WorldStore);
  /** The realm under the pointer or the keyboard. */
  protected readonly looked = signal<string | null>(null);
  protected readonly detail = computed(() => {
    const realms = this.store.realms();
    const here = this.store.selected()?.realm;
    return realms.find((r) => r.id === this.looked()) ?? realms.find((r) => r.name === here || r.id === here) ?? realms[0];
  });
}
