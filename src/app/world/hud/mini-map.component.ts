import { afterNextRender, Component, computed, DestroyRef, type ElementRef, inject, signal, viewChild } from '@angular/core';
import type { MapMarks, MapView } from '../engine/ctx';
import { WorldStore } from '../world-store';

const REFRESH_MS = 250;
/** Pixels along a side of the picture of the land. */
const DETAIL = 176;

/** The world from above: the realms in their holders' colours, the ships, the lairs and parties in the open country, and where the camera is. Click to fly. */
@Component({
  selector: 'app-mini-map',
  template: `
    <canvas #land width="${DETAIL}" height="${DETAIL}" aria-hidden="true"></canvas>
    @if (map(); as m) {
      <svg [attr.viewBox]="box()" role="group" aria-label="Map of the world">
        @for (r of realms(); track r.id) {
          <g role="button" tabindex="0" [attr.aria-label]="'Fly to ' + r.name" (click)="store.focusRealm(r.id)" (keydown.enter)="store.focusRealm(r.id)">
            <title>{{ r.name }}{{ r.place ? WHERE[r.place] : '' }}{{ r.holder ? ' · ' + r.holder : '' }}</title>
            <circle class="hit" [attr.cx]="r.x" [attr.cy]="r.z" r="280" />
            <circle class="realm" [class.apart]="r.place" [class.trouble]="r.trouble" [attr.cx]="r.x" [attr.cy]="r.z" r="130" [attr.fill]="r.css" />
          </g>
        }
        @if (marks(); as k) {
          @for (l of k.lairs; track l.key) {
            <path class="lair" [class.held]="l.held" d="M0 -62 L58 44 L-58 44 Z" [attr.transform]="'translate(' + l.x + ' ' + l.z + ')'" (click)="store.visit(l.key)">
              <title>{{ l.name }}</title>
            </path>
          }
          @for (p of k.parties; track p.key) {
            <circle class="ship" r="38" [attr.cx]="p.x" [attr.cy]="p.z" [attr.fill]="p.css" (click)="store.visit(p.key)">
              <title>{{ p.name }}</title>
            </circle>
          }
          @for (s of k.ships; track s.key) {
            <rect class="ship" x="-42" y="-42" width="84" height="84" [attr.fill]="s.css" [attr.transform]="'translate(' + s.x + ' ' + s.z + ') rotate(45)'" (click)="store.visit(s.key)">
              <title>{{ s.name }}</title>
            </rect>
          }
          <path class="eye" d="M0 -190 L105 130 L0 60 L-105 130 Z" [attr.transform]="'translate(' + eye().x + ' ' + eye().z + ') rotate(' + eye().deg + ')'" />
        }
      </svg>
    }
  `,
  styles: `
    :host {
      position: absolute;
      left: 18px;
      bottom: 22px;
      width: 176px;
      height: 176px;
      overflow: hidden;
      pointer-events: auto;
      border: 1px solid rgba(140, 180, 255, 0.2);
      border-radius: 10px;
      background: #0c1e38;
    }
    canvas,
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    canvas {
      opacity: 0.85;
    }
    g,
    .lair,
    .ship {
      cursor: pointer;
    }
    g:focus-visible {
      outline: none;
      .realm {
        stroke: #6fe2ff;
        stroke-width: 60;
      }
    }
    .hit {
      fill: transparent;
    }
    .realm {
      stroke: rgba(5, 8, 16, 0.85);
      stroke-width: 34;
    }
    .apart {
      stroke: #e8ecf4;
      stroke-dasharray: 62 40;
      stroke-width: 26;
    }
    .trouble {
      stroke: #ff3b56;
      stroke-width: 60;
      animation: trouble 1.2s ease-in-out infinite;
    }
    .ship {
      stroke: rgba(5, 8, 16, 0.85);
      stroke-width: 18;
    }
    .lair {
      fill: #8a93a6;
      stroke: rgba(5, 8, 16, 0.85);
      stroke-width: 16;
    }
    .lair.held {
      fill: #ff5a6e;
    }
    .eye {
      fill: #fff;
      stroke: #05070c;
      stroke-width: 24;
      pointer-events: none;
    }
    @keyframes trouble {
      50% {
        stroke-width: 120;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .trouble {
        animation: none;
      }
    }
  `,
})
export class MiniMapComponent {
  protected readonly store = inject(WorldStore);
  protected readonly WHERE = { sea: ' · under the sea', cave: ' · under the ground', sky: ' · above the clouds' };
  private readonly land = viewChild.required<ElementRef<HTMLCanvasElement>>('land');
  protected readonly map = signal<MapView | null>(null);
  protected readonly marks = signal<MapMarks | null>(null);

  protected readonly box = computed(() => {
    const s = this.map()?.size ?? 1;
    return `${-s / 2} ${-s / 2} ${s} ${s}`;
  });
  protected readonly realms = computed(() => {
    const now = new Map(this.store.realms().map((r) => [r.id, r]));
    return (this.map()?.realms ?? []).map((r) => {
      const v = now.get(r.id);
      return { ...r, css: v?.holder?.css ?? (r.place ? r.css : '#e8ecf4'), holder: v?.holder?.name, trouble: !!v?.underAttack };
    });
  });
  /** The camera, kept on the map when it flies past the edge. */
  protected readonly eye = computed(() => {
    const c = this.marks()?.camera;
    const edge = (this.map()?.size ?? 0) / 2 - 150;
    const keep = (v: number) => Math.max(-edge, Math.min(edge, v));
    return c ? { x: keep(c.x), z: keep(c.z), deg: (c.heading * 180) / Math.PI } : { x: 0, z: 0, deg: 0 };
  });

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      this.map.set(this.store.map());
      const image = this.store.mapImage(DETAIL);
      if (image) this.land().nativeElement.getContext('2d')?.putImageData(new ImageData(image, DETAIL), 0, 0);
      const read = () => this.marks.set(this.store.mapMarks());
      read();
      const timer = setInterval(read, REFRESH_MS);
      destroyed.onDestroy(() => clearInterval(timer));
    });
  }
}
