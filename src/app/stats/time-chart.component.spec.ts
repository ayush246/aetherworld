import { inputBinding, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TimeChartComponent, type Series } from './time-chart.component';

describe('TimeChartComponent', () => {
  // There is nothing to draw on here; the page is looked at in a real browser.
  beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
  afterEach(() => vi.restoreAllMocks());

  const times = signal([0, 60, 120]);
  const series = signal<Series[]>([]);
  async function draw() {
    const f = TestBed.createComponent(TimeChartComponent, {
      bindings: [inputBinding('title', () => 'Test'), inputBinding('times', times), inputBinding('series', series)],
    });
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const two: Series[] = [
    { key: 'a', label: 'A', color: 'red', values: [1, 2, 3] },
    { key: 'b', label: 'B', color: 'blue', values: [4, 5, 6] },
  ];

  it('names its series only when there is more than one', async () => {
    series.set(two);
    expect((await draw()).el.querySelectorAll('.legend button').length).toBe(2);
    series.set(two.slice(0, 1));
    expect((await draw()).el.querySelector('.legend')).toBeNull();
  });

  it('is read with the arrow keys', async () => {
    series.set(two);
    const { f, el } = await draw();
    const plot = el.querySelector('.plot')!;
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await f.whenStable();
    expect([...el.querySelectorAll('.tip p')].map((p) => p.textContent.trim())).toEqual(['3 A', '6 B']);
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await f.whenStable();
    expect(el.querySelector('.tip')!.textContent).toContain('0:01');
  });

  it('hides a series, but never the last one', async () => {
    series.set(two);
    const { f, el } = await draw();
    const [a, b] = el.querySelectorAll<HTMLButtonElement>('.legend button');
    a.click();
    b.click();
    await f.whenStable();
    expect([a, b].map((x) => x.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it('says so when there is nothing to draw', async () => {
    times.set([0]);
    expect((await draw()).el.textContent).toContain('Nothing to draw yet');
    times.set([0, 60, 120]);
  });
});
