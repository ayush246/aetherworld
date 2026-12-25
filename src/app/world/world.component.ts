import { afterNextRender, Component, DestroyRef, effect, type ElementRef, inject, input, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { Router } from '@angular/router';
import { HudOptionsStore } from './hud-options';
import { ChronicleComponent } from './hud/chronicle.component';
import { ControlsComponent } from './hud/controls.component';
import { KeysPanelComponent } from './hud/keys-panel.component';
import { MiniMapComponent } from './hud/mini-map.component';
import { OptionsPanelComponent } from './hud/options-panel.component';
import { PersonCardComponent } from './hud/person-card.component';
import { RealmListComponent } from './hud/realm-list.component';
import { TitleScreenComponent } from './hud/title-screen.component';
import { TopBarComponent } from './hud/top-bar.component';
import { PeoplePickerComponent, type PeopleFilter } from './ui/people-picker.component';
import { PowersPanelComponent } from './ui/powers-panel.component';
import { WorksListComponent } from './ui/works-list.component';
import { SandboxPanelComponent } from './hud/sandbox-panel.component';
import { WorldStore, type Panel } from './world-store';

const PANEL_KEYS: Record<string, Panel> = { KeyP: 'people', KeyC: 'works', KeyO: 'powers', KeyG: 'options', KeyB: 'sandbox' };

/** The world and the HUD over it. Its stylesheet is shared by everything inside. */
@Component({
  selector: 'app-world',
  imports: [
    ChronicleComponent,
    ControlsComponent,
    KeysPanelComponent,
    MiniMapComponent,
    OptionsPanelComponent,
    PeoplePickerComponent,
    PersonCardComponent,
    PowersPanelComponent,
    RealmListComponent,
    SandboxPanelComponent,
    TitleScreenComponent,
    TopBarComponent,
    WorksListComponent,
  ],
  templateUrl: './world.component.html',
  styleUrl: './world.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class WorldComponent {
  /** A page lies over the world: it goes on, unseen and deaf to the keyboard. */
  readonly covered = input(false);

  private readonly stage = viewChild.required<ElementRef<HTMLDivElement>>('stage');
  private readonly router = inject(Router);
  protected readonly store = inject(WorldStore);
  protected readonly hud = inject(HudOptionsStore);
  protected readonly o = this.hud.options;
  /** Kept here so that they survive closing the list. */
  protected readonly peopleQuery = signal('');
  protected readonly peopleFilter = signal<PeopleFilter>('all');

  constructor() {
    const destroyed = inject(DestroyRef);
    effect(() => this.store.setCovered(this.covered()));
    effect(() => {
      if (this.store.ready()) this.store.setThinking(this.o().thinking);
    });
    // The tool is put away with its panel.
    effect(() => {
      if (this.store.panel() !== 'sandbox') this.store.setTool(null);
    });
    effect(() => {
      // ?demo skips the title screen.
      if (this.store.ready() && new URLSearchParams(location.search).has('demo')) this.store.start();
    });
    afterNextRender(() => {
      const close = this.store.open(this.stage().nativeElement);
      // In the capture phase, ahead of the world's own keys.
      window.addEventListener('keydown', this.onKey, true);
      destroyed.onDestroy(() => {
        window.removeEventListener('keydown', this.onKey, true);
        close();
      });
    });
  }

  protected followPerson(id: number): void {
    if (this.store.followId(id)) this.store.panel.set(null);
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (this.covered()) {
      // Whatever is pressed is meant for the page. In a search box, the first Esc empties it.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement && e.target.value)) void this.router.navigateByUrl(this.router.createUrlTree(['/'], { queryParamsHandling: 'preserve' }));
      return;
    }
    if (!this.store.started()) return;
    // While a panel is open, Esc closes it (and does nothing else).
    if (e.key === 'Escape' && (this.store.panel() || this.hud.hidden())) {
      e.stopPropagation();
      // Browsers empty a search box on Esc; what was typed should still be there next time.
      e.preventDefault();
      this.store.panel.set(null);
      this.hud.hidden.set(false);
      return;
    }
    const typing = e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox');
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const panel = PANEL_KEYS[e.code];
    if (panel) this.store.togglePanel(panel);
    else if (e.key === '?') this.store.togglePanel('keys');
    else if (e.code === 'KeyM') this.store.toggleMute();
    else if (e.code === 'KeyH') this.hud.hidden.update((h) => !h);
    else if (e.code === 'KeyT') void this.router.navigate(['/stats'], { queryParamsHandling: 'preserve' });
  };
}
