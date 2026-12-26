/**
 * What stands in the way, read from the things themselves. Builders say where the bulk of what they
 * put up is (`Kit.solid`), but not every counter, fence, boulder and gatepost, and people walked
 * straight through whatever nobody had thought of. So once a place is finished, everything standing
 * between knee and head height is drawn onto a fine grid, and what no solid covers yet gets some.
 */
import * as THREE from 'three';
import type { Obstacles } from './obstacles';

/** Heights above the floor (metres) between which a thing is in somebody's way. */
const KNEE = 0.38;
const HEAD = 1.55;
/** Size of a grid cell, and of the squares that share one solid. */
const CELL = 0.25;
const PATCH = 0.5;
/** Small things (a post, a barrel) get one round solid instead of several. */
const SMALL = 1.7;
/** Room for somebody to stand at a place that has to stay open. */
const ROOM = 0.55;

export interface Ground {
  footing(x: number, z: number): number;
  /** Whether a point belongs to this place at all. */
  within(x: number, z: number): boolean;
  /** Places people go to: seats, doors, counters. They stay open. */
  keep: readonly { x: number; z: number }[];
}

export interface Footprint {
  x: number;
  z: number;
  r: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Whether a mesh is something one can bump into: not light, water, grass or leaves. */
function bodily(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || o.userData['ground'] || !m.castShadow || Array.isArray(m.material)) return false;
  return !m.material.transparent && !m.material.alphaTest && !m.material.userData['blades'] && !!m.geometry.attributes['position'];
}

/** The cells in which something stands that `solids` doesn't cover, as [i, j]. */
function bare(meshes: readonly THREE.Mesh[], land: Ground, solids: Obstacles): Map<number, [number, number]> {
  const cells = new Map<number, [number, number]>();
  const seen = new Set<number>();
  const floors = new Map<number, number>();
  /** Working out the height of the ground is dear, and many triangles stand on the same cell. */
  const floorAt = (x: number, z: number): number => {
    const k = key(Math.round(x / CELL), Math.round(z / CELL));
    let y = floors.get(k);
    if (y === undefined) floors.set(k, (y = land.footing(x, z)));
    return y;
  };
  const mark = (x: number, z: number) => {
    const i = Math.round(x / CELL);
    const j = Math.round(z / CELL);
    const k = key(i, j);
    if (seen.has(k)) return;
    seen.add(k);
    if (land.within(x, z) && !solids.blocked(i * CELL, j * CELL, 0, 0.12)) cells.set(k, [i, j]);
  };
  for (const o of meshes) {
    const p = o.geometry.attributes['position'];
    const { index } = o.geometry;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const ball = o.geometry.boundingSphere!;
    const swarm = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh) : null;
    const corners = index ? index.count : p.count;
    for (let n = 0; n < (swarm?.count ?? 1); n++) {
      if (swarm) {
        swarm.getMatrixAt(n, _m);
        _w.multiplyMatrices(o.matrixWorld, _m);
      } else _w.copy(o.matrixWorld);
      const r = ball.radius * _w.getMaxScaleOnAxis();
      if (r < 0.15) continue;
      _a.copy(ball.center).applyMatrix4(_w);
      if (r < 6) {
        const floor = floorAt(_a.x, _a.z);
        if (_a.y - r > floor + HEAD + 1 || _a.y + r < floor + KNEE) continue;
        // Wholly inside something solid already.
        if (solids.near(_a.x, _a.z, 0.1).some((s) => Math.hypot(s.x - _a.x, s.z - _a.z) + r < s.r + 0.12)) continue;
      }
      for (let t = 0; t < corners; t += 3) {
        const [i, j, k] = index ? [index.getX(t), index.getX(t + 1), index.getX(t + 2)] : [t, t + 1, t + 2];
        _a.fromBufferAttribute(p, i).applyMatrix4(_w);
        _b.fromBufferAttribute(p, j).applyMatrix4(_w);
        _c.fromBufferAttribute(p, k).applyMatrix4(_w);
        const long = Math.max(_a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a));
        // The floor hardly changes under a small triangle.
        const level = long < 2.5 ? floorAt((_a.x + _b.x + _c.x) / 3, (_a.z + _b.z + _c.z) / 3) : null;
        if (level !== null && (Math.min(_a.y, _b.y, _c.y) > level + HEAD || Math.max(_a.y, _b.y, _c.y) < level + KNEE)) continue;
        if (long < CELL) {
          mark((_a.x + _b.x + _c.x) / 3, (_a.z + _b.z + _c.z) / 3);
          continue;
        }
        const steps = Math.max(1, Math.min(160, Math.ceil(long / CELL)));
        for (let u = 0; u <= steps; u++) {
          for (let v = 0; v <= steps - u; v++) {
            const [ku, kv] = [u / steps, v / steps];
            const kw = 1 - ku - kv;
            const x = _a.x * ku + _b.x * kv + _c.x * kw;
            const y = _a.y * ku + _b.y * kv + _c.y * kw;
            const z = _a.z * ku + _b.z * kv + _c.z * kw;
            if (seen.has(key(Math.round(x / CELL), Math.round(z / CELL)))) continue;
            const floor = level ?? floorAt(x, z);
            if (y > floor + KNEE && y < floor + HEAD) mark(x, z);
          }
        }
      }
    }
  }
  return cells;
}

/** Round solids that cover the cells: one for each small thing, a chain of them along everything longer. */
function cover(cells: Map<number, [number, number]>): Footprint[] {
  const out: Footprint[] = [];
  const left = new Set(cells.keys());
  for (const [first, at] of cells) {
    if (!left.delete(first)) continue;
    // All that hangs together with this cell.
    const thing = [at];
    for (const [i, j] of thing) {
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) if (left.delete(key(i + di, j + dj))) thing.push([i + di, j + dj]);
      }
    }
    const [is, js] = [thing.map((c) => c[0]), thing.map((c) => c[1])];
    const [i0, i1, j0, j1] = [Math.min(...is), Math.max(...is), Math.min(...js), Math.max(...js)];
    const [w, d] = [(i1 - i0 + 1) * CELL, (j1 - j0 + 1) * CELL];
    // Crumbs at the edge of something solid.
    if (thing.length < 2 && w < 0.3) continue;
    if (Math.max(w, d) <= SMALL && Math.min(w, d) > Math.max(w, d) * 0.55) {
      out.push({ x: ((i0 + i1) / 2) * CELL, z: ((j0 + j1) / 2) * CELL, r: Math.max(0.18, (w + d) * 0.25) });
      continue;
    }
    const patches = new Map<number, { x: number; z: number; n: number }>();
    for (const [i, j] of thing) {
      const k = key(Math.floor((i * CELL) / PATCH), Math.floor((j * CELL) / PATCH));
      const q = patches.get(k);
      if (q) {
        q.x += i * CELL;
        q.z += j * CELL;
        q.n++;
      } else patches.set(k, { x: i * CELL, z: j * CELL, n: 1 });
    }
    for (const { x, z, n } of patches.values()) out.push({ x: x / n, z: z / n, r: n > 1 ? 0.3 : 0.2 });
  }
  return out;
}

/** The solids missing under `root` (whose matrices must be up to date). `still` tells what never moves. */
export function footprints(root: THREE.Object3D, land: Ground, solids: Obstacles, still: (o: THREE.Object3D) => boolean = () => true): Footprint[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (bodily(o) && still(o)) meshes.push(o);
  });
  return cover(bare(meshes, land, solids)).filter((s) => !land.keep.some((k) => (k.x - s.x) ** 2 + (k.z - s.z) ** 2 < (s.r + ROOM) ** 2));
}
