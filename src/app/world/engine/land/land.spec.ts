import { Land, N, SEA, type LandRealm } from './land';

/** The nexus, five realms round it and one far away, joined as the simulation joins them. */
function realms(): LandRealm[] {
  const at = (id: string, x: number, z: number, y: number, R: number): LandRealm => ({ id, x, z, y, R, rim: () => y - 3, gates: [] });
  const hub = at('nexus', 0, 0, 0, 112);
  const ring = [48, 26, 16, 22, 30].map((y, i) => {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    return at(`r${i}`, Math.cos(a) * 900, Math.sin(a) * 900, y, 108);
  });
  const far = at('far', Math.cos(-0.94) * 1750, Math.sin(-0.94) * 1750, 44, 110);
  const link = (a: LandRealm, b: LandRealm) => {
    for (const [p, q] of [[a, b], [b, a]]) {
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      const [dx, dz] = [(q.x - p.x) / l, (q.z - p.z) / l];
      p.gates.push({ to: q.id, dx, dz, x: p.x + dx * (p.R - 14), z: p.z + dz * (p.R - 14) });
    }
  };
  ring.forEach((r) => link(r, hub));
  link(far, ring[0]);
  link(far, ring[1]);
  return [hub, ...ring, far];
}

describe('land', () => {
  const land = new Land(realms());

  it('is made of solid numbers, with both land and sea', () => {
    expect(land.h.every(Number.isFinite)).toBe(true);
    const dry = land.h.filter((v) => v > SEA).length / (N * N);
    expect(dry).toBeGreaterThan(0.2);
    expect(dry).toBeLessThan(0.9);
    expect(land.rivers.length).toBeGreaterThan(3);
    expect(land.cities.length).toBeGreaterThan(3);
  });

  it('joins every pair of gates with one unbroken way', () => {
    expect(land.routes.length).toBe(7);
    for (const r of land.routes) {
      const [a, b] = [r.a, r.b].map((id) => land.realms.find((x) => x.id === id)!);
      const first = r.points[0];
      const last = r.points[r.points.length - 1];
      expect(Math.hypot(first.x - a.x, first.z - a.z)).toBeLessThan(a.R + 20);
      expect(Math.hypot(last.x - b.x, last.z - b.z)).toBeLessThan(b.R + 20);
      for (let i = 1; i < r.points.length; i++) {
        expect(Math.hypot(r.points[i].x - r.points[i - 1].x, r.points[i].z - r.points[i - 1].z)).toBeLessThan(40);
      }
    }
  });

  it('keeps travellers above the water', () => {
    for (const r of land.routes) for (const p of r.points) expect(p.y).toBeGreaterThan(SEA - 1);
  });

  it('is the same land every time', () => {
    const again = new Land(realms());
    expect(again.h).toEqual(land.h);
    expect(again.cities.map((c) => c.name)).toEqual(land.cities.map((c) => c.name));
  });
});
