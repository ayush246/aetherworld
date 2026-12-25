import { DecimalPipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { PerfView } from '../engine/ctx';
import { HudOptionsStore } from '../hud-options';
import { SymbolDirective } from '../ui/symbol.directive';
import { WorldStore, type Panel } from '../world-store';

/** Camera, panels, time and sound. */
@Component({
  selector: 'app-controls',
  imports: [DecimalPipe, RouterLink, SymbolDirective],
  template: `
    <div class="aw-group" role="group" aria-label="Camera">
      <button type="button" [class.aw-on]="store.mode() === 'director'" (click)="store.setMode('director')" title="Cinematic director (Esc)">
        <span class="material-symbols-outlined">movie</span>Director
      </button>
      <button type="button" [class.aw-on]="store.mode() === 'free'" (click)="store.setMode('free')" title="Free camera (W A S D to fly, drag to look)">
        <span class="material-symbols-outlined">360</span>Free
      </button>
      <button type="button" [class.aw-on]="store.mode() === 'follow'" (click)="store.followNext()" title="Follow next wielder (F)">
        <span class="material-symbols-outlined">person_pin_circle</span>Follow
      </button>
    </div>
    <div class="aw-group" role="group" aria-label="Panels">
      @for (p of panels; track p.id) {
        <button type="button" [class.aw-on]="store.panel() === p.id" [attr.aria-pressed]="store.panel() === p.id" (click)="store.togglePanel(p.id)" [title]="p.title">
          <span class="material-symbols-outlined">{{ p.icon }}</span>{{ p.label }}
        </button>
      }
      <a routerLink="/stats" title="Statistics and history (T)"><span class="material-symbols-outlined">monitoring</span>Statistics</a>
    </div>
    <div class="aw-group" role="group" aria-label="Time">
      <button type="button" class="aw-icon" [class.aw-on]="store.speed() === 0" (click)="store.togglePause()" [attr.aria-label]="store.speed() === 0 ? 'Resume' : 'Pause'">
        <span class="material-symbols-outlined">{{ store.speed() === 0 ? 'play_arrow' : 'pause' }}</span>
      </button>
      @for (sp of speeds; track sp) {
        <button type="button" [class.aw-on]="store.speed() === sp" (click)="store.setSpeed(sp)">{{ sp }}×</button>
      }
    </div>
    <div class="aw-group" role="group" aria-label="Display and sound">
      <button type="button" class="aw-icon" [class.aw-on]="store.panel() === 'options'" (click)="store.togglePanel('options')" title="HUD options (G)" aria-label="HUD options">
        <span class="material-symbols-outlined">tune</span>
      </button>
      <button type="button" class="aw-icon" (click)="store.toggleMute()" [attr.aria-label]="store.muted() ? 'Unmute' : 'Mute'" title="Sound (M)">
        <span class="material-symbols-outlined">{{ store.muted() ? 'volume_off' : 'volume_up' }}</span>
      </button>
    </div>
    @if (options().readout !== 'off') {
      <span class="aw-readout">
        <span class="aw-fps" title="Universe time: residents turn in at night and rifts open more often">{{ store.clock() }}</span>
        <span class="aw-fps" title="How fighters choose moves and abilities">{{ store.tactics() }}</span>
        @if (perf(); as p) {
          <span class="aw-fps" title="Frames a second, processor time for each, and draw calls">{{ p.fps | number: '1.0-0' }} fps · {{ p.frameMs | number: '1.1-1' }} ms · {{ p.draws | number }} draws</span>
        } @else {
          <span class="aw-fps">{{ store.fps() | number: '1.0-0' }} fps</span>
        }
      </span>
    }
  `,
  host: { class: 'aw-controls' },
})
export class ControlsComponent {
  protected readonly store = inject(WorldStore);
  protected readonly options = inject(HudOptionsStore).options;
  protected readonly speeds = [0.5, 1, 2, 4];
  protected readonly panels: { id: Panel; icon: string; label: string; title: string }[] = [
    { id: 'people', icon: 'group', label: 'People', title: 'Choose who to follow (P)' },
    { id: 'works', icon: 'construction', label: 'Creations', title: 'See what people have made (C)' },
    { id: 'powers', icon: 'flag', label: 'Powers', title: 'Factions, ships and wildlife (O)' },
    { id: 'sandbox', icon: 'category', label: 'Sandbox', title: 'Put things into the world (B)' },
  ];
  /** Only read when it is on show. */
  protected readonly perf = signal<PerfView | null>(null);

  constructor() {
    effect((onCleanup) => {
      if (this.options().readout !== 'full') {
        this.perf.set(null);
        return;
      }
      this.perf.set(this.store.perf());
      const timer = setInterval(() => this.perf.set(this.store.perf()), 500);
      onCleanup(() => clearInterval(timer));
    });
  }
}
