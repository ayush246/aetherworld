import type * as THREE from 'three';

/** A solid footprint on the ground: a vertical cylinder nobody can walk through. */
export interface Solid {
  x: number;
  z: number;
  r: number;
  /** Query stamp (internal, de-duplicates solids that span several cells). */
  q: number;
}

export interface Steer {
  x: number;
  z: number;
  side: number;
}

const CELL = 6;
/** How far ahead walkers look for something in the way. */
const LOOK = 3.5;

/**
 * Every solid in one realm, bucketed in a uniform grid so walkers only test the few
 * nearby. Walls are chains of overlapping circles; buildings are one or a few big ones.
 */
export class Obstacles {
  readonly list: Solid[] = [];
  private readonly grid = new Map<number, Solid[]>();
  private stamp = 0;
  private maxR = 0;
  private readonly found: Solid[] = [];

  private static key(ix: number, iz: number): number {
    return (ix + 2048) * 4096 + (iz + 2048);
  }

  add(x: number, z: number, r: number): void {
    this.enter({ x, z, r, q: 0 });
  }

  /** Take away every solid for which `gone` holds. */
  clear(gone: (s: Solid) => boolean): void {
    const left = this.list.filter((s) => !gone(s));
    if (left.length === this.list.length) return;
    this.list.length = 0;
    this.grid.clear();
    for (const s of left) this.enter(s);
  }

  private enter(s: Solid): void {
    const { x, z, r } = s;
    this.list.push(s);
    this.maxR = Math.max(this.maxR, r);
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL);
    const z1 = Math.floor((z + r) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = Obstacles.key(ix, iz);
        let cell = this.grid.get(k);
        if (!cell) this.grid.set(k, (cell = []));
        cell.push(s);
      }
    }
  }

  /** Solids whose cells overlap the square of half-size `range` around (x, z). Reused array. */
  near(x: number, z: number, range: number): Solid[] {
    const out = this.found;
    out.length = 0;
    if (!this.list.length) return out;
    const q = ++this.stamp;
    const x0 = Math.floor((x - range) / CELL);
    const x1 = Math.floor((x + range) / CELL);
    const z0 = Math.floor((z - range) / CELL);
    const z1 = Math.floor((z + range) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const cell = this.grid.get(Obstacles.key(ix, iz));
        if (!cell) continue;
        for (const s of cell) {
          if (s.q === q) continue;
          s.q = q;
          out.push(s);
        }
      }
    }
    return out;
  }

  /** True if a circle of radius r at (x, z) overlaps any solid (plus `pad`). */
  blocked(x: number, z: number, r: number, pad = 0): boolean {
    for (const s of this.near(x, z, r + pad)) {
      const m = s.r + r + pad;
      if ((s.x - x) ** 2 + (s.z - z) ** 2 < m * m) return true;
    }
    return false;
  }

  /** Push a walker of radius r out of any solid it overlaps. Returns true if it moved. */
  pushOut(pos: THREE.Vector3, r: number): boolean {
    if (!this.list.length) return false;
    let moved = false;
    for (const s of this.near(pos.x, pos.z, r)) {
      const dx = pos.x - s.x;
      const dz = pos.z - s.z;
      const m = s.r + r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= m * m) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-4) {
        pos.x = s.x + m;
      } else {
        pos.x = s.x + (dx / d) * m;
        pos.z = s.z + (dz / d) * m;
      }
      moved = true;
    }
    return moved;
  }

  /**
   * Steering for a walker at (px, pz) heading along the unit vector (ux, uz) toward
   * something `dist` away. Returns a new heading around the nearest solid in the way, or
   * null if the way is clear. `side` (±1) keeps a walker going round the same way while it
   * follows a wall, so it doesn't dither at the middle of one; 0 picks the shorter side.
   */
  steer(px: number, pz: number, ux: number, uz: number, r: number, dist: number, side: number): Steer | null {
    if (!this.list.length) return null;
    const look = Math.min(LOOK, dist);
    let best: Solid | null = null;
    let bestT = Infinity;
    for (const s of this.near(px + ux * look * 0.5, pz + uz * look * 0.5, look * 0.5 + this.maxR + r)) {
      const vx = s.x - px;
      const vz = s.z - pz;
      const t = vx * ux + vz * uz;
      const clear = s.r + r + 0.25;
      if (t < -clear * 0.5 || t - s.r > look) continue;
      const lat = Math.abs(vx * uz - vz * ux);
      if (lat >= clear) continue;
      // The target itself is closer than this obstacle's near face: walk on.
      if (dist < t - s.r) continue;
      if (t < bestT) {
        bestT = t;
        best = s;
      }
    }
    if (!best) return null;
    const vx = best.x - px;
    const vz = best.z - pz;
    const vl = Math.hypot(vx, vz) || 1;
    // Tangent around the obstacle; pick the side closest to where we want to go.
    let tx = -vz / vl;
    let tz = vx / vl;
    if (!side) side = tx * ux + tz * uz >= 0 ? 1 : -1;
    tx *= side;
    tz *= side;
    // Lean outward when already close to its surface.
    const press = Math.max(0, Math.min(1, (best.r + r + 0.5 - vl) / 1.2));
    let x = tx - (vx / vl) * press + ux * 0.15;
    let z = tz - (vz / vl) * press + uz * 0.15;
    const l = Math.hypot(x, z) || 1;
    x /= l;
    z /= l;
    return { x, z, side };
  }
}
