/**
 * Finding a way round. Walkers normally just steer round whatever is in front of them
 * (obstacles.ts), which is cheap and looks natural but can trap them in corners and behind walls.
 * When someone stops getting anywhere, this finds a real route: A* over a 1.5 m grid, pulled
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
function clear(o: Obstacles, a: Waypoint, b: Waypoint, r: number): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.ceil(d / 0.6);
  for (let i = 1; i <= n; i++) if (o.blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, r)) return false;
  return true;
}

// The grid is centred on the walker and reaches 384 m each way, well past any realm's far side.
// Its arrays are kept between searches: a cell counts only if its mark is from the current one.
const SIDE = 512;
const HALF = SIDE / 2;
const START = HALF * SIDE + HALF;
let search = 0;
const known = new Uint32Array(SIDE * SIDE);
const free = new Uint8Array(SIDE * SIDE);
const reached = new Uint32Array(SIDE * SIDE);
const cost = new Float64Array(SIDE * SIDE);
const back = new Int32Array(SIDE * SIDE);
const done = new Uint32Array(SIDE * SIDE);

export function findRoute(o: Obstacles, from: Waypoint, to: Waypoint, r: number, inside: (x: number, z: number) => boolean): Route | null {
  const now = ++search;
  const px = (i: number) => from.x + i * STEP;
  const pz = (j: number) => from.z + j * STEP;
  const gi = Math.round((to.x - from.x) / STEP);
  const gj = Math.round((to.z - from.z) / STEP);
  const open = (i: number, j: number): boolean => {
    if (i < -HALF || j < -HALF || i >= HALF || j >= HALF) return false;
    const k = (i + HALF) * SIDE + j + HALF;
    if (known[k] !== now) {
      known[k] = now;
      free[k] = inside(px(i), pz(j)) && !o.blocked(px(i), pz(j), r + 0.1) ? 1 : 0;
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
  while (scores.length && visits++ < MAX_VISITS) {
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
    const g = cost[k];
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if ((!di && !dj) || !open(i + di, j + dj)) continue;
        // No squeezing diagonally between two solids.
        if (di && dj && (!open(i + di, j) || !open(i, j + dj))) continue;
        const nk = k + di * SIDE + dj;
        const ng = g + (di && dj ? 1.414 : 1);
        if (reached[nk] === now && ng >= cost[nk]) continue;
        reached[nk] = now;
        cost[nk] = ng;
        back[nk] = k;
        push(ng + h(i + di, j + dj), nk);
      }
    }
  }
  if (best === START) return null;
  const path: Waypoint[] = [];
  for (let k = best; k !== START; k = back[k]) path.push({ x: px(Math.floor(k / SIDE) - HALF), z: pz((k % SIDE) - HALF) });
  path.reverse();
  const short = bestH > 0 || o.blocked(to.x, to.z, r);
  if (!short) path[path.length - 1] = { x: to.x, z: to.z };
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
