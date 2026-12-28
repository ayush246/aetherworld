/**
 * Finding a way round. Walkers normally just steer round whatever is in front of them
 * (obstacles.ts), which is cheap and looks natural but can trap them in corners and behind walls.
 * When something stands between them and where they are going, or they stop getting anywhere,
 * this finds a real route: A* over a 1.5 m grid (a finer one where that finds nothing), pulled
 * straight wherever the way is clear.
 */
import type { Obstacles } from './obstacles';

export interface Waypoint {
  x: number;
  z: number;
}

const STEP = 1.5;
const MAX_VISITS = 9000;

export interface Route {
  points: Waypoint[];
  /** The goal itself is inside something solid: the last point is the closest one can get. */
  short: boolean;
}

/** True if a walker of radius r can go straight from a to b. */
export function clear(o: Obstacles, a: Waypoint, b: Waypoint, r: number): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (!(d < SIDE * STEP)) return false;
  const n = Math.ceil(d / 0.6);
  for (let i = 1; i <= n; i++) if (o.blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, r)) return false;
  return true;
}

// The grid is centred on the walker and reaches 384 m each way, well past any realm's far side.
// Its arrays are kept between searches: a cell counts only if its mark is from the current one.
const SIDE = 512;
const HALF = SIDE / 2;
const START = HALF * SIDE + HALF;
let searches = 0;
const known = new Uint32Array(SIDE * SIDE);
const free = new Uint8Array(SIDE * SIDE);
const reached = new Uint32Array(SIDE * SIDE);
const cost = new Float64Array(SIDE * SIDE);
const back = new Int32Array(SIDE * SIDE);
const done = new Uint32Array(SIDE * SIDE);

/** The same, over a finer grid, for gaps the ordinary one steps over. */
const FINE = 0.7;

/** The way from one place to another for somebody of radius r: over the coarse grid if that will do (or if not looking `closely`). */
export function findRoute(o: Obstacles, from: Waypoint, to: Waypoint, r: number, inside: (x: number, z: number) => boolean, closely = true): Route | null {
  const route = search(o, from, to, r, inside, STEP);
  if (!closely || (route && !route.short)) return route;
  // (Somewhere solid can only ever be got near to.)
  const end = route?.points.at(-1);
  if ((end && Math.hypot(end.x - to.x, end.z - to.z) < 6 && o.blocked(to.x, to.z, r)) || Math.hypot(to.x - from.x, to.z - from.z) > (SIDE * FINE) / 2) return route;
  return search(o, from, to, r, inside, FINE) ?? route;
}

function search(o: Obstacles, from: Waypoint, to: Waypoint, r: number, inside: (x: number, z: number) => boolean, step: number): Route | null {
  const now = ++searches;
  const px = (i: number) => from.x + i * step;
  const pz = (j: number) => from.z + j * step;
  const gi = Math.round((to.x - from.x) / step);
  const gj = Math.round((to.z - from.z) / step);
  const open = (i: number, j: number): boolean => {
    if (i < -HALF || j < -HALF || i >= HALF || j >= HALF) return false;
    const k = (i + HALF) * SIDE + j + HALF;
    if (known[k] !== now) {
      known[k] = now;
      free[k] = inside(px(i), pz(j)) && !o.blocked(px(i), pz(j), step === FINE ? r : r + 0.1) ? 1 : 0;
    }
    return free[k] === 1;
  };
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - gi);
    const dz = Math.abs(j - gj);
    return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
  };
  // Binary heap: scores, and the cell each belongs to.
  const scores: number[] = [];
  const cells: number[] = [];
  const swap = (a: number, b: number) => {
    const s = scores[a];
    scores[a] = scores[b];
    scores[b] = s;
    const c = cells[a];
    cells[a] = cells[b];
    cells[b] = c;
  };
  const push = (score: number, cell: number) => {
    let n = scores.push(score) - 1;
    cells.push(cell);
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (scores[p] <= scores[n]) break;
      swap(p, n);
      n = p;
    }
  };
  const pop = (): number => {
    const top = cells[0];
    const score = scores.pop()!;
    const cell = cells.pop()!;
    if (scores.length) {
      scores[0] = score;
      cells[0] = cell;
      for (let n = 0; ; ) {
        let c = 2 * n + 1;
        if (c >= scores.length) break;
        if (c + 1 < scores.length && scores[c + 1] < scores[c]) c++;
        if (scores[n] <= scores[c]) break;
        swap(c, n);
        n = c;
      }
    }
    return top;
  };
  reached[START] = now;
  cost[START] = 0;
  push(h(0, 0), START);
  // If the goal can't be reached, settle for the closest place that can.
  let best = START;
  let bestH = h(0, 0);
  let visits = 0;
  // Somewhere near by that is closed in shouldn't have the whole country searched for a way to it.
  // Beside a wall the goal's cell may count as blocked though the goal itself is open: a cell next to it will do.
  const tight = !open(gi, gj) && !o.blocked(to.x, to.z, r);
  let there = false;
  const round = Math.hypot(to.x - from.x, to.z - from.z) + (step === FINE ? 14 : 45);
  const most = Math.min(step === FINE ? MAX_VISITS * 3 : MAX_VISITS, (Math.PI * round * round) / (step * step));
  while (scores.length && visits++ < most) {
    const k = pop();
    if (done[k] === now) continue;
    done[k] = now;
    const i = Math.floor(k / SIDE) - HALF;
    const j = (k % SIDE) - HALF;
    const d = h(i, j);
    if (d < bestH) {
      bestH = d;
      best = k;
    }
    if (i === gi && j === gj) break;
    if (tight && d < 3 && clear(o, { x: px(i), z: pz(j) }, to, r)) {
      there = true;
      best = k;
      break;
    }
    const g = cost[k];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if ((!di && !dj) || !open(i + di, j + dj)) continue;
        // No squeezing diagonally between two solids.
        if (di && dj && (!open(i + di, j) || !open(i, j + dj))) continue;
        const nk = k + di * SIDE + dj;
        const ng = g + (di && dj ? 1.414 : 1);
        if (reached[nk] === now && ng >= cost[nk]) continue;
        // Two posts can stand too close together to pass, and yet leave the cells on either side open.
        if (o.blocked(px(i + di / 2), pz(j + dj / 2), r)) continue;
        reached[nk] = now;
        cost[nk] = ng;
        back[nk] = k;
        push(ng + h(i + di, j + dj), nk);
      }
    }
  }
  if (best === START) return there ? { points: [{ x: to.x, z: to.z }], short: false } : null;
  const path: Waypoint[] = [];
  for (let k = best; k !== START; k = back[k]) path.push({ x: px(Math.floor(k / SIDE) - HALF), z: pz((k % SIDE) - HALF) });
  path.reverse();
  const short = !there && (bestH > 0 || o.blocked(to.x, to.z, r));
  if (there) path.push({ x: to.x, z: to.z });
  else if (!short) path[path.length - 1] = { x: to.x, z: to.z };
  // Pull the string tight.
  const points: Waypoint[] = [];
  let a: Waypoint = from;
  for (let i = 0; i < path.length; ) {
    let j = Math.min(path.length - 1, i + 24);
    while (j > i && !clear(o, a, path[j], r)) j--;
    points.push(path[j]);
    a = path[j];
    i = j + 1;
  }
  return { points, short };
}

const BESIDE = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

/**
 * Where in a realm people can walk to at all. Buildings, walls and rocks here and there close off
 * a pocket of ground: whoever ends up in one (a door that opens into it, a hard knock) can't get out,
 * and nobody can reach anything placed there. Worked out once, on the same grid as routes.
 */
export class Reach {
  private readonly half: number;
  private readonly side: number;
  /** Which connected patch of open ground each cell belongs to; 0 is blocked. */
  private readonly patch: Uint16Array;
  private main = 0;

  constructor(o: Obstacles, private readonly x: number, private readonly z: number, radius: number, r: number) {
    this.half = Math.ceil(radius / STEP);
    this.side = this.half * 2 + 1;
    const { half, side } = this;
    const patch = (this.patch = new Uint16Array(side * side));
    const seen = new Uint8Array(side * side);
    for (let i = 0; i < side; i++) {
      for (let j = 0; j < side; j++) {
        const dx = (i - half) * STEP;
        const dz = (j - half) * STEP;
        if (dx * dx + dz * dz >= radius * radius || o.blocked(x + dx, z + dz, r + 0.1)) seen[i * side + j] = 1;
      }
    }
    let most = 0;
    let patches = 0;
    const todo: number[] = [];
    for (let k = 0; k < seen.length; k++) {
      if (seen[k]) continue;
      patches++;
      let size = 0;
      seen[k] = 1;
      todo.push(k);
      while (todo.length) {
        const c = todo.pop()!;
        patch[c] = patches;
        size++;
        // The outermost cells are beyond the radius, so there is always a neighbour to look at.
        const cx = x + (Math.floor(c / side) - half) * STEP;
        const cz = z + ((c % side) - half) * STEP;
        for (const [di, dj] of BESIDE) {
          const n = c + di * side + dj;
          // Two posts can stand too close together to pass, and yet leave the cells on either side open.
          if (seen[n] || o.blocked(cx + (di * STEP) / 2, cz + (dj * STEP) / 2, r)) continue;
          seen[n] = 1;
          todo.push(n);
        }
      }
      if (size > most) {
        most = size;
        this.main = patches;
      }
    }
  }

  private ok(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.side && j < this.side && this.patch[i * this.side + j] === this.main;
  }

  /** Whether someone standing here can walk to the rest of the realm. */
  has(x: number, z: number): boolean {
    const i = (x - this.x) / STEP + this.half;
    const j = (z - this.z) / STEP + this.half;
    // Beside a wall the nearest cell may count as blocked: any corner of the square around them will do.
    const [a, b] = [Math.floor(i), Math.floor(j)];
    return this.ok(a, b) || this.ok(a + 1, b) || this.ok(a, b + 1) || this.ok(a + 1, b + 1);
  }

  /** The nearest place people can get to, within `range`. */
  nearest(x: number, z: number, range = 20): Waypoint | null {
    const ci = Math.round((x - this.x) / STEP) + this.half;
    const cj = Math.round((z - this.z) / STEP) + this.half;
    const n = Math.ceil(range / STEP);
    let best: Waypoint | null = null;
    let bd = range;
    for (let i = ci - n; i <= ci + n; i++) {
      for (let j = cj - n; j <= cj + n; j++) {
        if (!this.ok(i, j)) continue;
        const p = { x: this.x + (i - this.half) * STEP, z: this.z + (j - this.half) * STEP };
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    return best;
  }
}
