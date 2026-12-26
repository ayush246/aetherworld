import { ChangeDetectionStrategy, Component, effect, input, output, signal, ViewEncapsulation } from '@angular/core';
import { PercentPipe } from '@angular/common';
import type { PowersView } from '../engine/ctx';
import { SymbolDirective } from './symbol.directive';

const REFRESH_MS = 1000;
export type PowersTab = 'factions' | 'ventures' | 'ships' | 'places' | 'wildlife';

/** Who holds what and who fights whom, who is out in the open country and what lurks there, the ships, the places people go, and the animals. Exists only while open. Styled by world.component.scss. */
@Component({
  selector: 'app-powers-panel',
  imports: [PercentPipe, SymbolDirective],
  templateUrl: './powers-panel.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PowersPanelComponent {
  readonly load = input.required<() => PowersView | null>();
  /** Something to fly to: "cove", "sea:2", "place:nexus-arena", "wild:arcane:deer". */
  readonly visit = output<string>();
  readonly realm = output<string>();
  readonly closed = output<void>();

  protected readonly view = signal<PowersView | null>(null);
  protected readonly tab = signal<PowersTab>('factions');
  protected readonly errand = { hunt: 'pets', bounty: 'swords', explore: 'explore', trek: 'hiking' };
  protected readonly lair = { camp: 'camping', glass: 'blur_on', sight: 'castle' };
  protected readonly tabs: { id: PowersTab; label: string }[] = [
    { id: 'factions', label: 'Factions' },
    { id: 'ventures', label: 'Ventures' },
    { id: 'ships', label: 'Ships' },
    { id: 'places', label: 'Places' },
    { id: 'wildlife', label: 'Wildlife' },
  ];

  constructor() {
    effect((onCleanup) => {
      const load = this.load();
      this.view.set(load());
      const timer = setInterval(() => this.view.set(load()), REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
  }
}
