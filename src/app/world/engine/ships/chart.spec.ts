import { Chart } from './chart';

/** Open water with a long wall of land across x = 0 that can only be passed far to the north. */
const wall = (x: number, z: number) => !(Math.abs(x) < 60 && z > -700);
/** Water with a lake cut off from it. */
const lake = (x: number, z: number) => Math.hypot(x, z) < 200 || Math.hypot(x, z) > 400;

describe('sea chart', () => {
  it('steers round land, never across it', () => {
    const c = new Chart(2048, 32, wall);
    let [x, z] = [-500, 500];
    for (let i = 0; i < 4000 && Math.hypot(500 - x, 500 - z) > 40; i++) {
      const to = c.steer(x, z, 500, 500)!;
      const d = Math.hypot(to.x - x, to.z - z) || 1;
      x += ((to.x - x) / d) * Math.min(6, d);
      z += ((to.z - z) / d) * Math.min(6, d);
      expect(wall(x, z)).toBe(true);
    }
    expect(Math.hypot(500 - x, 500 - z)).toBeLessThanOrEqual(40);
  });

  it('knows which waters are joined', () => {
    const c = new Chart(2048, 32, lake);
    expect(c.reachable(0, 0, 100, 50)).toBe(true);
    expect(c.reachable(0, 0, 700, 0)).toBe(false);
    expect(c.sailable(300, 0)).toBe(false);
    const p = c.nearest(300, 0)!;
    expect(lake(p.x, p.z)).toBe(true);
  });
});
