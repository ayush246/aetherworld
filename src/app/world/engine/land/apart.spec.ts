import * as THREE from 'three';
import { APART, descent, farSights, LINKS, wayTo } from './apart';
import { roofAt, SEA_LEVEL, SKIRT, skirtRise } from './place';
import type { Realm, RealmDef } from './realm';

/** As much of a realm as the ways need: flat, with gates where they are asked for. */
function flat(def: Pick<RealmDef, 'id' | 'name' | 'center' | 'radius' | 'place'>, toward: THREE.Vector3[]): Realm {
  const gates = toward.map((p) => {
    const dir = p.clone().sub(def.center).setY(0).normalize();
    return { dir, pos: def.center.clone().addScaledVector(dir, def.radius - 14) };
  });
  return {
    def, center: def.center, radius: def.radius, gates, gateTo: () => gates[0],
    distToCenter: (p: THREE.Vector3) => Math.hypot(p.x - def.center.x, p.z - def.center.z),
    ground: () => def.center.y, height: () => def.center.y,
  } as unknown as Realm;
}

const land = { id: 'nexus' as const, name: 'Land', center: new THREE.Vector3(0, 20, 0), radius: 110 };
/** Hills to fly over, and the sea. */
const surface = (x: number, z: number) => Math.max(SEA_LEVEL, 60 * Math.cos(x / 300) * Math.cos(z / 260));

describe('the shape of the realms apart', () => {
  it('closes a cavern over with a roof that is highest in the middle and meets the wall', () => {
    let last = Infinity;
    for (let d = 0; d <= 120; d += 4) {
      const h = roofAt(108, d);
      expect(h).toBeLessThanOrEqual(last);
      last = h;
    }
    expect(roofAt(108, 0)).toBeGreaterThan(60);
    expect(last).toBe(0);
  });

  it('lets the sea bed climb away from a realm without a step', () => {
    expect(skirtRise(0, 10, 10)).toBe(0);
    for (let d = 1; d < SKIRT; d++) expect(Math.abs(skirtRise(d, d, 0) - skirtRise(d - 1, d - 1, 0))).toBeLessThan(1.5);
  });

  it('gives each two ways to the land', () => {
    for (const r of APART) expect(new Set(LINKS[r.id]).size).toBe(2);
  });

  it('digs the shaft outside the cavern, from above the sea to its tunnels', () => {
    const def = APART.find((r) => r.place === 'cave')!;
    const cave = flat(def, [new THREE.Vector3(-600, 0, 500), new THREE.Vector3(-1600, 0, 500)]);
    const d = descent(cave);
    expect(Math.hypot(d.x - def.center.x, d.z - def.center.z)).toBeGreaterThan(def.radius + d.r + 8);
    expect(d.top).toBeGreaterThan(SEA_LEVEL);
    for (const t of d.tunnels) expect(t.at(-1)!.distanceTo(new THREE.Vector3(d.x, d.foot, d.z))).toBeLessThan(0.01);
  });

  it.each(APART.map((d) => [d.name, d] as const))('leads from %s to the land without going through anything', (_, def) => {
    const from = flat(def, [land.center, land.center.clone().add(new THREE.Vector3(500, 0, 0))]);
    const to = flat(land, [def.center]);
    const { points } = wayTo(from, to, surface);
    expect(points[0].y).toBeCloseTo(def.center.y + 0.2);
    expect(points.at(-1)!.y).toBeCloseTo(land.center.y + 0.2);
    points.forEach((p, i) => {
      expect([p.x, p.y, p.z].every(Number.isFinite)).toBe(true);
      if (i) expect(Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y, p.z - points[i - 1].z)).toBeLessThan(70);
      const home = Math.hypot(p.x, p.z) < land.radius + 40;
      const own = Math.hypot(p.x - def.center.x, p.z - def.center.z) < def.radius + SKIRT;
      if (p.way === 'air' && !home && !own) expect(p.y).toBeGreaterThan(surface(p.x, p.z));
      if (p.way === 'dive') expect(p.y).toBeLessThan(SEA_LEVEL);
    });
  });

  it('has something to look at from outside', () => {
    const all = farSights(APART.map((d) => flat(d, [land.center, land.center])));
    expect(all.map((v) => v.name).join()).toContain('The Maw');
  });
});
