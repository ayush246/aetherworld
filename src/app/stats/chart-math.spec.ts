import { clockLabel, nearest, perMinute, runs, ticks, timeTicks } from './chart-math';

describe('chart maths', () => {
  it('picks round steps that cover the data', () => {
    expect(ticks(10)).toEqual([0, 5, 10]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
    expect(ticks(0)).toEqual([0, 1]);
    expect(ticks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(ticks(9731).at(-1)!).toBeGreaterThanOrEqual(9731);
  });
  it('puts time marks on round moments', () => {
    expect(timeTicks(100, 3700, 6)).toEqual([600, 1200, 1800, 2400, 3000, 3600]);
    expect(timeTicks(0, 86400 * 365, 5).length).toBeLessThanOrEqual(6);
    expect(clockLabel(3660)).toBe('1:01');
  });
  it('leaves gaps open', () => {
    expect(runs([0, 60, 120, 5000, 5060], 900)).toEqual([[0, 2], [3, 4]]);
    expect(runs([], 900)).toEqual([]);
  });
  it('turns totals into rates', () => expect(perMinute([0, 60, 180], [0, 5, 25])).toEqual([5, 5, 10]));
  it('finds the nearest moment', () => {
    expect([-5, 29, 31, 999].map((t) => nearest([0, 60, 120], t))).toEqual([0, 0, 1, 2]);
    expect(nearest([7], 100)).toBe(0);
  });
});
