import { Component, computed, inject, signal } from '@angular/core';
import { clockLabel, nearest, stretches, timeTicks } from './chart-math';
import { FACTION_CHART } from './look';
import { StatsApi } from './stats-api';

/** Every faction starts with this many realms: its homeland. */
const HOME = 2;
/** Height of a row's drawing, in its own units; the width is 1000. */
const TALL = 40;

/**
 * How many realms each faction held over time: a row each, all to the same scale, against a line at
 * the size of its homeland. Point at it, or use the arrow keys, and the numbers on the right are
 * those of that moment.
 */
@Component({
  selector: 'app-held-chart',
  template: `
    <figcaption>
      <h2>Realms held by each faction</h2>
      <p>The dashed line is the homeland of {{ home }} realms: above it a faction has conquered, below it, lost ground</p>
    </figcaption>
    @if (times().length > 1) {
      <div class="rows" tabindex="0" role="group" aria-label="Realms held by each faction. Use the arrow keys to read values." (pointermove)="point($event)" (pointerleave)="at.set(null)" (blur)="at.set(null)" (keydown.arrowLeft)="step(-1, $event)" (keydown.arrowRight)="step(1, $event)">
        @for (r of rows(); track r.id) {
          <span class="name"><i [style.background]="r.color"></i>{{ r.name }}</span>
          <svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true" [style.color]="r.color">
            <line class="home" x1="0" x2="1000" [attr.y1]="homeY()" [attr.y2]="homeY()" />
            <path class="area" [attr.d]="r.area" />
            <path class="line" [attr.d]="r.line" />
            @if (cursor(); as x) {
              <line class="cursor" [attr.x1]="x * 10" [attr.x2]="x * 10" y1="0" y2="40" />
            }
          </svg>
          <b>{{ r.values[shown()] }}</b>
        }
        <div class="axis" aria-hidden="true">
          @for (t of marks(); track t.time) {
            <small [style.left.%]="t.x">{{ label(t.time) }}</small>
          }
        </div>
        <span class="when" role="status">{{ at() === null ? 'Now' : label(times()[shown()]) }}</span>
      </div>
      <details (toggle)="table.set($any($event.target).open)">
        <summary>Numbers</summary>
        @if (table()) {
          <div class="scroll" tabindex="0">
            <table>
              <thead>
                <tr><th scope="col">Time</th>@for (r of rows(); track r.id) {<th scope="col">{{ r.name }}</th>}</tr>
              </thead>
              <tbody>
                @for (t of times(); track t; let i = $index) {
                  <tr><th scope="row">{{ label(t) }}</th>@for (r of rows(); track r.id) {<td>{{ r.values[i] }}</td>}</tr>
                }
              </tbody>
            </table>
          </div>
        }
      </details>
    } @else {
      <p class="empty">Nothing to draw yet. A reading is taken every minute of universe time while the world runs.</p>
    }
  `,
  styleUrls: ['./time-chart.component.scss', './held-chart.component.scss'],
  host: { role: 'figure', 'aria-label': 'Realms held by each faction' },
})
export class HeldChartComponent {
  private readonly api = inject(StatsApi);
  protected readonly home = HOME;
  protected readonly label = clockLabel;
  protected readonly times = this.api.times;
  protected readonly table = signal(false);
  /** Which sample is being read; otherwise the numbers are the newest. */
  protected readonly at = signal<number | null>(null);
  protected readonly shown = computed(() => Math.min(this.at() ?? Infinity, this.times().length - 1));

  private readonly held = computed(() => FACTION_CHART.map((f) => ({ ...f, values: this.api.samples().map((s) => s.held[f.id] ?? 0) })));
  /** One scale for all rows, so that they can be compared. */
  private readonly top = computed(() => this.held().reduce((m, f) => f.values.reduce((a, b) => Math.max(a, b), m), HOME * 2));
  protected readonly homeY = computed(() => this.y(HOME));

  protected readonly rows = computed(() => {
    const parts = stretches(this.times());
    return this.held().map((f) => {
      let [line, area] = ['', ''];
      for (const [from, to] of parts) {
        // A realm changes hands at once: level until the next reading, then straight up or down.
        let d = `M${this.x(from)} ${this.y(f.values[from])}`;
        for (let i = from + 1; i <= to; i++) if (f.values[i] !== f.values[i - 1]) d += `H${this.x(i)}V${this.y(f.values[i])}`;
        d += `H${this.x(to)}`;
        line += d;
        area += `${d}V${TALL}H${this.x(from)}Z`;
      }
      return { ...f, line, area };
    });
  });

  protected readonly cursor = computed(() => (this.at() === null ? null : Math.max(0.05, this.x(this.shown()) / 10)));
  protected readonly marks = computed(() => {
    const t = this.times();
    const [from, to] = [t[0], t[t.length - 1]];
    // Names of moments right at the edges would stick out.
    return timeTicks(from, to, 6).map((time) => ({ time, x: ((time - from) / (to - from)) * 100 })).filter((m) => m.x > 3 && m.x < 97);
  });

  /** Across, for sample `i`: 0 to 1000. */
  private x(i: number): number {
    const t = this.times();
    return Math.round(((t[i] - t[0]) / (t[t.length - 1] - t[0])) * 10000) / 10;
  }

  /** Down, for `n` realms, leaving room for the thickness of the line. */
  private y(n: number): number {
    return Math.round((TALL - 1.5 - (n / this.top()) * (TALL - 3)) * 10) / 10;
  }

  protected point(e: PointerEvent): void {
    const box = (e.currentTarget as HTMLElement).querySelector('svg')!.getBoundingClientRect();
    const t = this.times();
    const share = (e.clientX - box.left) / box.width;
    this.at.set(share < 0 || share > 1 ? null : nearest(t, t[0] + share * (t[t.length - 1] - t[0])));
  }

  protected step(by: number, e: Event): void {
    e.preventDefault();
    this.at.set(Math.max(0, Math.min(this.times().length - 1, this.shown() + by)));
  }
}
