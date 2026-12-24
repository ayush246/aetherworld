import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import type { EventKind, HudState, ResumeInfo, WorldHandle } from './engine/ctx';
import { PeoplePickerComponent, type PeopleFilter } from './ui/people-picker.component';
import { PowersPanelComponent } from './ui/powers-panel.component';
import { SymbolDirective } from './ui/symbol.directive';
import { ClockPipe, DurationPipe } from './ui/time-pipes';
import { WorksListComponent } from './ui/works-list.component';

const EVENT_ICONS: Record<EventKind, string> = {
  combat: 'swords',
  rift: 'blur_on',
  duel: 'sports_martial_arts',
  travel: 'conversion_path',
  ultimate: 'bolt',
  fall: 'heart_broken',
  life: 'auto_awesome',
  victory: 'verified_user',
  craft: 'construction',
  war: 'flag',
  pirate: 'sailing',
  wild: 'pets',
};

@Component({
  selector: 'app-world',
  imports: [ClockPipe, DecimalPipe, DurationPipe, PeoplePickerComponent, PercentPipe, PowersPanelComponent, SymbolDirective, WorksListComponent],
  templateUrl: './world.component.html',
  styleUrl: './world.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorldComponent {
  private readonly stage = viewChild.required<ElementRef<HTMLDivElement>>('stage');
  private readonly destroyRef = inject(DestroyRef);
  private handle: WorldHandle | null = null;

  protected readonly progress = signal(0);
  protected readonly progressLabel = signal('Preparing');
  protected readonly ready = signal(false);
  protected readonly started = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hud = signal<HudState | null>(null);
  protected readonly muted = signal(false);
  /** Set when a saved universe was continued. */
  protected readonly resume = signal<ResumeInfo | null>(null);
  protected readonly confirmReset = signal(false);
  protected readonly resetting = signal(false);
  protected readonly speeds = [0.5, 1, 2, 4];
  protected readonly icons = EVENT_ICONS;
  protected readonly keys: [string, string][] = [
    ['W A S D', 'Fly the free camera'],
    ['Click / drag', 'Mouse look (free cam)'],
    ['Q / E', 'Fly down / up'],
    ['Shift', 'Fly faster'],
    ['Click', 'Follow a person'],
    ['Esc', 'Back to the director'],
    ['F', 'Follow the next wielder'],
    ['← / →', 'Previous / next person here'],
    ['P', 'Choose who to follow'],
    ['C', 'See what people have made'],
    ['O', 'Factions, ships and wildlife'],
    ['1 – 0', 'Fly to a realm'],
    ['V', 'Next city, lake or mountain'],
    ['Space', 'Pause time'],
    ['+ / −', 'Time speed'],
    ['M', 'Mute'],
  ];

  constructor() {
    afterNextRender(() => {
      window.addEventListener('keydown', this.onWindowKey, true);
      void this.boot();
    });
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('keydown', this.onWindowKey, true);
      this.handle?.dispose();
    });
  }

  private async boot(): Promise<void> {
    try {
      const { createWorld } = await import('./engine/world');
      const handle = await createWorld(this.stage().nativeElement, {
        onProgress: (p, label) => {
          this.progress.set(p);
          this.progressLabel.set(label);
        },
        onState: (s) => this.hud.set(s),
        onResume: (info) => this.resume.set(info),
      });
      // The component may have gone away while the world was loading.
      if (this.destroyRef.destroyed) {
        handle.dispose();
        return;
      }
      this.handle = handle;
      this.ready.set(true);
      if (new URLSearchParams(location.search).has('demo')) this.started.set(true);
    } catch (e) {
      console.error(e);
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }

  protected enter(): void {
    if (!this.handle) return;
    this.started.set(true);
    this.handle.start();
  }

  protected setSpeed(s: number): void {
    this.handle?.setSpeed(s);
  }

  protected togglePause(): void {
    const h = this.hud();
    this.handle?.setSpeed(h && h.speed > 0 ? 0 : 1);
  }

  protected director(): void {
    this.handle?.setMode('director');
  }

  protected free(): void {
    this.handle?.setMode('free');
  }

  protected followNext(): void {
    this.handle?.followNext();
  }

  protected followStep(dir: 1 | -1): void {
    this.handle?.followStep(dir);
  }

  // ------------------------------------------------------ people list

  protected readonly peopleOpen = signal(false);
  protected readonly peopleQuery = signal('');
  protected readonly peopleFilter = signal<PeopleFilter>('all');
  protected readonly loadPeople = () => this.handle?.people() ?? [];

  protected togglePeople(): void {
    this.peopleOpen.update((open) => !open);
    this.worksOpen.set(false);
    this.powersOpen.set(false);
  }

  protected closePeople(): void {
    this.peopleOpen.set(false);
  }

  protected followPerson(id: number): void {
    if (this.handle?.followId(id)) this.closePeople();
  }

  // ------------------------------------------------------ creations

  protected readonly worksOpen = signal(false);
  protected readonly loadWorks = () => this.handle?.works() ?? [];

  protected toggleWorks(): void {
    this.worksOpen.update((open) => !open);
    this.peopleOpen.set(false);
    this.powersOpen.set(false);
  }

  protected visitWork(id: string): void {
    this.handle?.visitWork(id);
  }

  // ------------------------------------------------------ powers

  protected readonly powersOpen = signal(false);
  protected readonly loadPowers = () => this.handle?.powers() ?? null;

  protected togglePowers(): void {
    this.powersOpen.update((open) => !open);
    this.peopleOpen.set(false);
    this.worksOpen.set(false);
  }

  protected visit(key: string): void {
    this.handle?.visit(key);
  }

  /** Runs in the capture phase, ahead of the world's own keys. */
  private readonly onWindowKey = (e: KeyboardEvent) => {
    if (!this.started()) return;
    // While a list is open, Esc closes it (and does nothing else).
    if (e.key === 'Escape' && (this.peopleOpen() || this.worksOpen() || this.powersOpen())) {
      e.stopPropagation();
      // Browsers empty a search box on Esc; what was typed should still be there next time.
      e.preventDefault();
      this.closePeople();
      this.worksOpen.set(false);
      this.powersOpen.set(false);
      return;
    }
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyP') this.togglePeople();
    else if (e.code === 'KeyC') this.toggleWorks();
    else if (e.code === 'KeyO') this.togglePowers();
    else if (e.code === 'KeyM') this.mute();
  };

  protected focus(id: string): void {
    this.handle?.focusRealm(id);
  }

  protected mute(): void {
    if (this.handle) this.muted.set(this.handle.toggleMute());
  }

  protected async newUniverse(): Promise<void> {
    if (!this.handle || this.resetting()) return;
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      return;
    }
    this.resetting.set(true);
    await this.handle.newUniverse();
  }
}
