import { describe, expect, it } from 'vitest';
import { Pace, SCALES } from './pace';

/** Run for some seconds at a frame rate, with the processor busy for `work` seconds of each frame. */
function run(
  pace: Pace,
  seconds: number,
  fps: number | ((scale: number) => number),
  work = 0.005,
): number {
  let changes = 0;
  for (let t = 0; t < seconds;) {
    const dt = 1 / (typeof fps === 'number' ? fps : fps(pace.scale));
    if (pace.frame(dt, work)) changes++;
    t += dt;
  }
  return changes;
}

describe('Pace', () => {
  it('draws at full size while there is time', () => {
    const pace = new Pace();
    expect(run(pace, 60, 100)).toBe(0);
    expect(pace.scale).toBe(1);
  });

  it('draws smaller when the card is slow, and full size again afterwards', () => {
    const pace = new Pace();
    run(pace, 20, 35);
    expect(pace.scale).toBe(SCALES.at(-1));
    run(pace, 60, 160);
    expect(pace.scale).toBe(1);
  });

  it('leaves the size alone when the processor is what is slow', () => {
    const pace = new Pace();
    expect(run(pace, 30, 40, 0.024)).toBe(0);
  });

  it('is not put off by a single slow second', () => {
    const pace = new Pace();
    for (let i = 0; i < 10; i++) {
      run(pace, 1.01, 50);
      run(pace, 2.1, 110);
    }
    expect(pace.scale).toBe(1);
  });

  it('does not keep going back and forth', () => {
    const pace = new Pace();
    // Fast enough when small to promise more than the larger size can hold.
    expect(run(pace, 600, (s) => (s === 1 ? 70 : 125))).toBeLessThan(20);
  });
});
