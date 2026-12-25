import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HeldChartComponent } from './held-chart.component';
import { StatsApi } from './stats-api';

describe('HeldChartComponent', () => {
  const samples = [
    { t: 0, held: { cinder: 2, veil: 2 } },
    { t: 60, held: { cinder: 3, veil: 1 } },
    { t: 120, held: { cinder: 4, veil: 0 } },
  ];
  async function draw(list = samples) {
    TestBed.configureTestingModule({ providers: [{ provide: StatsApi, useValue: { samples: signal(list), times: signal(list.map((s) => s.t)) } }] });
    const f = TestBed.createComponent(HeldChartComponent);
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }
  const numbers = (el: HTMLElement) => [...el.querySelectorAll('.rows b')].map((b) => Number(b.textContent));

  it('has a row for each faction, with what it holds now', async () => {
    const { el } = await draw();
    expect(numbers(el)).toEqual([4, 0, 0, 0, 0]);
    expect(el.querySelector('.when')!.textContent).toBe('Now');
  });

  it('is read with the arrow keys', async () => {
    const { f, el } = await draw();
    el.querySelector('.rows')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await f.whenStable();
    expect(numbers(el)).toEqual([3, 0, 0, 1, 0]);
    expect(el.querySelector('.when')!.textContent).toBe('0:01');
  });

  it('draws nothing across a time it knows nothing of', async () => {
    const { el } = await draw([0, 9000].flatMap((from) => Array.from({ length: 10 }, (_, i) => ({ t: from + i * 60, held: { cinder: 2, veil: 2 } }))));
    expect(el.querySelector('.line')!.getAttribute('d')!.match(/M/g)!.length).toBe(2);
  });

  it('says so when there is nothing to draw', async () => {
    expect((await draw(samples.slice(0, 1))).el.textContent).toContain('Nothing to draw yet');
  });
});
