import { CITY, Land, N, REALM, SEA, STEP } from './land';
import { lengthOf, Trails } from './trails';
import { trees } from './woods';

const at = (x: number, z: number) => Math.round(z / STEP + (N - 1) / 2) * N + Math.round(x / STEP + (N - 1) / 2);

function plain(change: (h: Float32Array, use: Uint8Array) => void = () => undefined): Trails {
  const h = new Float32Array(N * N).fill(20);
  const use = new Uint8Array(N * N);
  change(h, use);
  return new Trails(h, use);
}

const box = (g: Record<number, number>, x0: number, x1: number, z0: number, z1: number, v: number) => {
  for (let z = z0; z <= z1; z += STEP) for (let x = x0; x <= x1; x += STEP) g[at(x, z)] = v;
};

describe('Trails', () => {
  it('goes straight over open ground', () => {
    const way = plain().route({ x: 0, z: 0 }, { x: 300, z: 90 })!;
    expect(way.length).toBe(1);
    expect(way[0]).toEqual({ x: 300, z: 90 });
  });

  it('goes round what is in the way', () => {
    const t = plain((_h, use) => box(use, 80, 160, -400, 200, CITY));
    const from = { x: 0, z: 0 };
    const way = t.route(from, { x: 300, z: 0 })!;
    expect(way.length).toBeGreaterThan(1);
    expect(lengthOf(from, way)).toBeGreaterThan(400);
    for (const p of way) expect(t.country(p.x, p.z)).toBeGreaterThan(0);
  });

  it('knows there is no way over the sea or up a cliff', () => {
    const sea = plain((h) => box(h, 400, 480, -3584, 3584, SEA - 5));
    expect(sea.country(0, 0)).not.toBe(sea.country(800, 0));
    expect(sea.route({ x: 0, z: 0 }, { x: 800, z: 0 })).toBeNull();
    const cliff = plain((h) => box(h, 400, 3584, -3584, 3584, 140));
    expect(cliff.route({ x: 0, z: 0 }, { x: 800, z: 0 })).toBeNull();
  });

  it('finds the nearest open ground', () => {
    const t = plain((_h, use) => box(use, -60, 60, -60, 60, REALM));
    expect(t.country(0, 0)).toBe(0);
    const p = t.near(0, 0)!;
    expect(t.country(p.x, p.z)).toBeGreaterThan(0);
    expect(t.near(0, 0, 0)).toBeNull();
  });

  it('joins realms on the real land, and the trees there never move', () => {
    const ring = [0, 1, 2, 3, 4].map((i) => (i / 5) * Math.PI * 2 - Math.PI / 2);
    const y = [48, 26, 16, 22, 30];
    const places = [{ x: 0, z: 0, y: 0 }, ...ring.map((a, i) => ({ x: Math.cos(a) * 900, z: Math.sin(a) * 900, y: y[i] }))];
    const land = new Land(places.map((p, i) => ({ id: `r${i}`, ...p, R: 110, rim: () => p.y, gates: [] })));
    const t = new Trails(land.h, land.use);
    const near = places.map((p) => t.near(p.x, p.z, 8));
    expect(near.filter(Boolean).length).toBeGreaterThan(4);
    const wood = trees(land, 6, 6);
    expect(trees(land, 6, 6)).toEqual(wood);
  });
});
