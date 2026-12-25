import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, type ElementRef, input, signal, untracked, viewChild } from '@angular/core';
import { Chart, Filler, LinearScale, LineController, LineElement, PointElement, type ChartDataset, type Plugin, type Point, type ScriptableContext } from 'chart.js';
import { clockLabel, nearest, stretches, ticks, timeTicks } from './chart-math';

Chart.register(Filler, LinearScale, LineController, LineElement, PointElement);

export interface Series {
  key: string;
  label: string;
  color: string;
  values: number[];
}

type LineChart = Chart<'line', Point[]>;

const GRID = 'rgba(200, 220, 255, 0.07)';
const clear = (hex: string, alpha: number) => hex + Math.round(alpha * 255).toString(16).padStart(2, '0');

/** A soft glow under a lone line, fading towards the axis. */
function glow(color: string) {
  return ({ chart }: ScriptableContext<'line'>) => {
    const area = chart.chartArea;
    if (!area) return 'transparent';
    const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    g.addColorStop(0, clear(color, 0.34));
    g.addColorStop(1, clear(color, 0.02));
    return g;
  };
}

/** The line through the moment being read. */
const crosshair: Plugin<'line'> = {
  id: 'crosshair',
  beforeDatasetsDraw(chart) {
    const at = chart.getActiveElements()[0];
    if (!at) return;
    const { ctx, chartArea: a } = chart;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(at.element.x, a.top);
    ctx.lineTo(at.element.x, a.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

/** Across a time nobody recorded, a faint dashed line from the last thing known to the next. */
const bridge: Plugin<'line'> = {
  id: 'bridge',
  beforeDatasetsDraw(chart) {
    const { ctx } = chart;
    const { x, y } = chart.scales;
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 5]);
    ctx.globalAlpha = 0.55;
    for (const set of chart.data.datasets) {
      const points = set.data as { x: number; y: number }[];
      ctx.strokeStyle = set.borderColor as string;
      points.forEach((p, i) => {
        if (!Number.isNaN(p.y) || !i || i + 1 >= points.length) return;
        const [a, b] = [points[i - 1], points[i + 1]];
        ctx.beginPath();
        ctx.moveTo(x.getPixelForValue(a.x), y.getPixelForValue(a.y));
        ctx.lineTo(x.getPixelForValue(b.x), y.getPixelForValue(b.y));
        ctx.stroke();
      });
    }
    ctx.restore();
  },
};

/**
 * Numbers over universe time, drawn by Chart.js. Point at it, or focus it and use the arrow keys, to read any moment; the table below has every number.
 */
@Component({
  selector: 'app-time-chart',
  imports: [DecimalPipe],
  template: `
    <figcaption>
      <h2>{{ title() }}</h2>
      @if (latest(); as l) {
        <p class="now">
          <b>{{ l.value | number: '1.0-1' }}</b>
          @if (l.change) {
            <span>{{ l.change > 0 ? '▲' : '▼' }} {{ l.size | number: '1.0-1' }} over the time shown</span>
          }
        </p>
      }
      @if (note()) {
        <p>{{ note() }}</p>
      }
      @if (series().length > 1) {
        <div class="legend">
          @for (s of series(); track s.key) {
            <button type="button" [attr.aria-pressed]="!hidden().has(s.key)" title="Show or hide" (click)="toggle(s.key)"><i [style.background]="s.color"></i>{{ s.label }}</button>
          }
        </div>
      }
    </figcaption>
    @if (times().length > 1) {
      <div class="plot" tabindex="0" role="group" [style.height.px]="height()" [attr.aria-label]="title() + '. Use the arrow keys to read values.'" (pointermove)="point($event)" (pointerleave)="at.set(null)" (blur)="at.set(null)" (keydown.arrowLeft)="step(-1, $event)" (keydown.arrowRight)="step(1, $event)">
        <canvas #canvas aria-hidden="true"></canvas>
        @if (reading(); as r) {
          <div class="tip" role="status" [class.left]="tip().left" [style.left.px]="tip().x">
            <small>Universe time {{ label(r.time) }}</small>
            @for (row of r.rows; track row.key) {
              <p><i [style.background]="row.color"></i><b>{{ row.value | number: '1.0-1' }}</b> {{ row.label }}</p>
            }
          </div>
        }
      </div>
      <details (toggle)="table.set($any($event.target).open)">
        <summary>Numbers</summary>
        @if (table()) {
          <div class="scroll" tabindex="0">
            <table>
              <thead>
                <tr><th scope="col">Time</th>@for (s of series(); track s.key) {<th scope="col">{{ s.label }}</th>}</tr>
              </thead>
              <tbody>
                @for (t of times(); track t; let i = $index) {
                  <tr><th scope="row">{{ label(t) }}</th>@for (s of series(); track s.key) {<td>{{ s.values[i] | number: '1.0-1' }}</td>}</tr>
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
  styleUrl: './time-chart.component.scss',
  host: { role: 'figure', '[attr.aria-label]': 'title()' },
})
export class TimeChartComponent {
  readonly title = input.required<string>();
  readonly note = input('');
  readonly times = input.required<readonly number[]>();
  readonly series = input.required<readonly Series[]>();
  readonly height = input(210);

  protected readonly label = clockLabel;
  /** Which sample is being read. */
  protected readonly at = signal<number | null>(null);
  protected readonly tip = signal({ x: 0, left: false });
  protected readonly table = signal(false);
  protected readonly hidden = signal<ReadonlySet<string>>(new Set());
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: LineChart | null = null;

  private readonly shown = computed(() => this.series().filter((s) => !this.hidden().has(s.key)));

  /** The newest number and how far it has come, for a chart of one thing. */
  protected readonly latest = computed(() => {
    const v = this.series()[0]?.values;
    if (this.series().length !== 1 || !v?.length) return null;
    const change = Math.round((v[v.length - 1] - v[0]) * 10) / 10;
    return { value: v[v.length - 1], change, size: Math.abs(change) };
  });

  protected readonly reading = computed(() => {
    const [i, times] = [this.at(), this.times()];
    if (i === null || i >= times.length) return null;
    const rows = this.shown().map((s) => ({ key: s.key, label: s.label, color: s.color, value: s.values[i] ?? 0 }));
    return { time: times[i], rows };
  });

  /** Where each stretch without a gap ends: nothing is known of the time until the next one, so only a faint dashed line crosses it. */
  private readonly breaks = computed(() => new Set(stretches(this.times()).map(([, end]) => end)));

  constructor() {
    effect((onCleanup) => {
      const canvas = this.canvas()?.nativeElement;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      untracked(() => this.build(canvas));
      onCleanup(() => {
        this.chart?.destroy();
        this.chart = null;
      });
    });
    // New numbers are put in place at once: moving the lines on every save would only distract.
    effect(() => {
      const [datasets, scales] = [this.datasets(), this.scales()];
      const { chart } = this;
      if (!chart) return;
      chart.data.datasets = datasets;
      chart.options.scales = scales;
      chart.update('none');
      untracked(() => this.mark(this.at()));
    });
    effect(() => this.mark(this.at()));
  }

  private build(canvas: HTMLCanvasElement): void {
    this.chart = new Chart<'line', Point[]>(canvas, {
      type: 'line',
      data: { datasets: this.datasets() },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        // Reading is done by this component, so that it works by keyboard and is spoken too.
        events: [],
        parsing: false,
        normalized: true,
        layout: { padding: { top: 6, right: 10 } },
        scales: this.scales(),
      },
      plugins: [bridge, crosshair],
    });
  }

  private readonly datasets = computed((): ChartDataset<'line', Point[]>[] => {
    const [times, breaks] = [this.times(), this.breaks()];
    const last = times.length - 1;
    return this.shown().map((s) => ({
      label: s.label,
      // A point without a value ends the line; it goes just after the last one known.
      data: times.flatMap((x, i) => [{ x, y: s.values[i] ?? 0 }, ...(breaks.has(i) && i < last ? [{ x: x + 1, y: NaN }] : [])]),
      borderColor: s.color,
      backgroundColor: glow(s.color),
      borderWidth: 2,
      borderJoinStyle: 'round',
      borderCapStyle: 'round',
      clip: 6,
      fill: 'origin',
      // It flows, without overshooting.
      cubicInterpolationMode: 'monotone',
      pointRadius: ({ dataIndex }) => (dataIndex !== last + breaks.size - 1 ? 0 : 3.5),
      pointBackgroundColor: s.color,
      pointHoverRadius: 5,
      pointHoverBackgroundColor: s.color,
      pointHoverBorderColor: '#0a0e19',
      pointHoverBorderWidth: 2,
    }));
  });

  private readonly scales = computed(() => {
    const times = this.times();
    const series = this.shown();
    const top = times.reduce((m, _, i) => Math.max(m, Math.max(0, ...series.map((s) => s.values[i] ?? 0))), 0);
    const marks = ticks(top);
    const text = { color: '#8691a6', font: { family: 'Roboto', size: 11 }, padding: 6 };
    return {
      x: {
        type: 'linear' as const,
        min: times[0],
        max: times[times.length - 1],
        grid: { display: false },
        border: { color: 'rgba(200, 220, 255, 0.2)' },
        afterBuildTicks: (axis: { ticks: { value: number }[]; width: number; chart: { width: number } }) => {
          axis.ticks = timeTicks(times[0], times[times.length - 1], Math.max(2, Math.floor(axis.chart.width / 90))).map((value) => ({ value }));
        },
        ticks: { ...text, autoSkip: false, maxRotation: 0, callback: (v: string | number) => clockLabel(Number(v)) },
      },
      y: {
        type: 'linear' as const,
        min: 0,
        max: marks[marks.length - 1],
        grid: { color: GRID, drawTicks: false },
        border: { display: false },
        ticks: { ...text, stepSize: marks[1] },
      },
    };
  });

  /** Light up sample `i` in the chart, and put the box with its numbers beside it. */
  private mark(i: number | null): void {
    const { chart } = this;
    if (!chart) return;
    // The points that end a line are not samples.
    const extra = i === null ? 0 : [...this.breaks()].filter((b) => b < i).length;
    chart.setActiveElements(i === null || i >= this.times().length ? [] : chart.data.datasets.map((_, datasetIndex) => ({ datasetIndex, index: i + extra })));
    chart.draw();
    if (i === null || i >= this.times().length) return;
    const x = chart.scales['x'].getPixelForValue(this.times()[i]);
    this.tip.set({ x, left: x > chart.width / 2 });
  }

  protected toggle(key: string): void {
    const next = new Set(this.hidden());
    if (!next.delete(key)) next.add(key);
    // Something has to be left to look at.
    if (next.size < this.series().length) this.hidden.set(next);
  }

  protected point(e: PointerEvent): void {
    const x = this.chart?.scales['x'];
    if (x) this.at.set(nearest(this.times(), x.getValueForPixel(e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left) ?? 0));
  }

  protected step(by: number, e: Event): void {
    e.preventDefault();
    const last = this.times().length - 1;
    this.at.update((i) => Math.max(0, Math.min(last, (i ?? last + (by < 0 ? 1 : 0)) + by)));
  }
}
