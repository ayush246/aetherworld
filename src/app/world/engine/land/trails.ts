/**
 * Ways across open country, where there are no roads. The land is looked at in cells of 32 m: what
 * is too steep, built up or under the sea is closed, and a route goes over what is left, rather
 * round a hill than over it and through a river only where there is no way round, then is pulled straight wherever the going allows. Pure.
 */
import { CITY, N, REALM, ROAD, SEA, STEP, WATER } from './land';

/** Grid steps in a cell. */
const K = 4;
const SIDE = Math.floor((N - 1) / K);
const CELL = K * STEP;
const HALF = (SIDE * CELL) / 2;
/** Steepest slope anybody will take on foot. */
const STEEP = 0.95;

export interface Point {
  x: number;
  z: number;
}

export class Trails {
  /** What a cell costs to cross for each metre; 0: closed. */
  private readonly cost = new Float32Array(SIDE * SIDE);
  /** Which patch of joined-up country a cell belongs to; 0: closed. */
  private readonly patch = new Uint16Array(SIDE * SIDE);

  /** `h` and `use`: ground heights and what occupies them, on the land's own grid (N by N). */
  constructor(h: ArrayLike<number>, use: ArrayLike<number>) {
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) this.cost[j * SIDE + i] = this.survey(h, use, i, j);
    let n = 0;
    const queue: number[] = [];
    for (let k = 0; k < this.cost.length; k++) {
      if (!this.cost[k] || this.patch[k]) continue;
      this.patch[k] = ++n;
      queue.push(k);
      while (queue.length) for (const [c] of this.around(queue.pop()!)) {
        if (this.patch[c]) continue;
        this.patch[c] = n;
        queue.push(c);
      }
    }
  }

  private survey(h: ArrayLike<number>, use: ArrayLike<number>, i: number, j: number): number {
    let worst = 0;
    let road = false;
    let wet = false;
    for (let b = 0; b <= K; b++) {
      for (let a = 0; a <= K; a++) {
        const q = (j * K + b) * N + i * K + a;
        if (use[q] & (CITY | REALM) || h[q] < SEA + 1) return 0;
        if (use[q] & ROAD) road = true;
        if (use[q] & WATER) wet = true;
        if (a) worst = Math.max(worst, Math.abs(h[q] - h[q - 1]) / STEP);
        if (b) worst = Math.max(worst, Math.abs(h[q] - h[q - N]) / STEP);
      }
    }
    return worst > STEEP ? 0 : 1 + worst * 3 - (road ? 0.25 : 0) + (wet ? 6 : 0);
  }

  private at(x: number, z: number): number {
    const i = Math.floor((x + HALF) / CELL);
    const j = Math.floor((z + HALF) / CELL);
    return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? -1 : j * SIDE + i;
  }

  private mid(k: number): Point {
    return { x: ((k % SIDE) + 0.5) * CELL - HALF, z: (Math.floor(k / SIDE) + 0.5) * CELL - HALF };
  }

  /** The open cells round one, with the distance to each in cells. No cutting a closed corner. */
  private around(k: number): [number, number][] {
    const out: [number, number][] = [];
    const i = k % SIDE;
    const j = Math.floor(k / SIDE);
    const open = (a: number, b: number) => a >= 0 && b >= 0 && a < SIDE && b < SIDE && this.cost[b * SIDE + a] > 0;
    for (let b = -1; b <= 1; b++) {
      for (let a = -1; a <= 1; a++) {
        if ((!a && !b) || !open(i + a, j + b) || (a && b && !(open(i + a, j) && open(i, j + b)))) continue;
        out.push([(j + b) * SIDE + i + a, a && b ? Math.SQRT2 : 1]);
      }
    }
    return out;
  }

  /** Which patch of joined-up country a point is in (0: nowhere anybody walks). */
  country(x: number, z: number): number {
    const k = this.at(x, z);
    return k < 0 ? 0 : this.patch[k];
  }

  /** The nearest open ground to a point: itself, or the middle of a cell near by. */
  near(x: number, z: number, reach = 3, patch = 0): Point | null {
    const fits = (k: number) => k >= 0 && (patch ? this.patch[k] === patch : this.patch[k] > 0);
    if (fits(this.at(x, z))) return { x, z };
    let best: Point | null = null;
    let bd = Infinity;
    for (let b = -reach; b <= reach; b++) {
      for (let a = -reach; a <= reach; a++) {
        const k = this.at(x + a * CELL, z + b * CELL);
        if (!fits(k)) continue;
        const p = this.mid(k);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    return best;
  }

  private clear(a: Point, b: Point): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(d / (CELL / 4));
    const [nx, nz] = d ? [-(b.z - a.z) / d, (b.x - a.x) / d] : [0, 0];
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / (n || 1);
      const z = a.z + ((b.z - a.z) * i) / (n || 1);
      // With elbow room: a line along the very edge of a cliff is no path.
      for (const w of [0, -5, 5]) {
        const k = this.at(x + nx * w, z + nz * w);
        if (k < 0 || !this.cost[k] || this.cost[k] > 2.6) return false;
      }
    }
    return true;
  }

  /** A way from one point to another, both on open ground, ending at the second. Null: there is none on foot. */
  route(from: Point, to: Point): Point[] | null {
    const start = this.at(from.x, from.z);
    const goal = this.at(to.x, to.z);
    if (start < 0 || goal < 0 || !this.patch[start] || this.patch[start] !== this.patch[goal]) return null;
    const g = new Map<number, number>([[start, 0]]);
    const came = new Map<number, number>();
    const done = new Set<number>();
    const [gx, gz] = [goal % SIDE, Math.floor(goal / SIDE)];
    const left = (k: number) => Math.hypot((k % SIDE) - gx, Math.floor(k / SIDE) - gz) * 0.75;
    const heap: [number, number][] = [[left(start), start]];
    const push = (f: number, k: number) => {
      let c = heap.length;
      heap.push([f, k]);
      for (; c > 0; ) {
        const p = (c - 1) >> 1;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const pop = (): number => {
      const top = heap[0][1];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const l = i * 2 + 1;
          const c = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l;
          if (c >= heap.length || heap[i][0] <= heap[c][0]) break;
          [heap[i], heap[c]] = [heap[c], heap[i]];
          i = c;
        }
      }
      return top;
    };
    while (heap.length) {
      const k = pop();
      if (k === goal) break;
      if (done.has(k)) continue;
      done.add(k);
      for (const [c, d] of this.around(k)) {
        const cost = g.get(k)! + (d * (this.cost[k] + this.cost[c])) / 2;
        if (cost >= (g.get(c) ?? Infinity)) continue;
        g.set(c, cost);
        came.set(c, k);
        push(cost + left(c), c);
      }
    }
    const cells: Point[] = [{ x: to.x, z: to.z }];
    for (let k = came.get(goal); k !== undefined && k !== start; k = came.get(k)) cells.push(this.mid(k));
    cells.push({ x: from.x, z: from.z });
    cells.reverse();
    // Straight on, as far as can be seen.
    const out: Point[] = [];
    for (let i = 0; i < cells.length - 1; ) {
      let j = Math.min(cells.length - 1, i + 12);
      while (j > i + 1 && !this.clear(cells[i], cells[j])) j--;
      out.push(cells[j]);
      i = j;
    }
    return out;
  }
}

/** Metres along a way. */
export function lengthOf(from: Point, way: readonly Point[]): number {
  let d = 0;
  let at = from;
  for (const p of way) {
    d += Math.hypot(p.x - at.x, p.z - at.z);
    at = p;
  }
  return d;
}
