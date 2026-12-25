import { DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SymbolDirective } from '../ui/symbol.directive';
import { ClockPipe, DurationPipe } from '../ui/time-pipes';
import { EVENT_KINDS, WorldStore } from '../world-store';
import { KEYS } from './keys';

/** Shown while the world loads, and until the observer enters. Also what the server renders. */
@Component({ selector: 'app-title-screen', imports: [ClockPipe, DecimalPipe, DurationPipe, RouterLink, SymbolDirective], templateUrl: './title-screen.component.html' })
export class TitleScreenComponent {
  protected readonly store = inject(WorldStore);
  protected readonly kinds = EVENT_KINDS;
  protected readonly keys = KEYS;
  protected readonly confirmReset = signal(false);
  protected readonly resetting = signal(false);

  protected async newUniverse(): Promise<void> {
    if (this.resetting()) return;
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      return;
    }
    this.resetting.set(true);
    await this.store.newUniverse();
  }
}
