/**
 * The land that joins the realms: two continents, a southern isle and scattered islets in one
 * ocean, with mountain ranges, rivers that run downhill to the sea, lakes, roads, shipping lanes
 * and cities. Everything is worked out once at start-up from fixed seeds, so the world is the
 * same every time, and baked into grids that are cheap to look up.
 *
 * This file is geography only (numbers, no three.js); landscape.ts draws it.
 *
 * The realms came first: each keeps its own terrain inside its circle, and the land rises or
 * falls to meet its edge.
 */
import { createNoise2D } from 'simplex-noise';

/** Sea level, metres. Every realm lies above it. */
export const SEA = -14;
/** The world is a square this many metres across, centred on the Nexus. */
export const SIZE = 7168;
/** Metres between the points of the height grid. */
export const STEP = 8;
/** Points along one side of the height grid. */
export const N = SIZE / STEP + 1;
/** Width of the skirt that joins a realm's own ground to the land around it. */
export const APRON = 40;

const HALF = SIZE / 2;

/** What occupies a grid cell (bit flags): nothing grows on these. */
export const ROAD = 1;
export const CITY = 2;
export const WATER = 4;
export const REALM = 8;

export interface LandRealm {
  id: string;
  x: number;
  z: number;
  y: number;
  R: number;
  /** Height of the realm's own ground at a world position on its edge. */
  rim(x: number, z: number): number;
  gates: { to: string; x: number; z: number; dx: number; dz: number }[];
}

/** How a stretch of a route is travelled. */
export type Way = 'road' | 'bridge' | 'sea';

export interface RoutePoint {
  x: number;
  y: number;
  z: number;
  way: Way;
}

export interface Route {
  a: string;
  b: string;
  points: RoutePoint[];
}

export interface City {
  name: string;
  x: number;
  y: number;
  z: number;
  r: number;
  port: boolean;
  /** Direction to the water, for ports. */
  quay: number;
  /** The realm whose style it builds in. */
  near: string;
}

export interface River {
  points: { x: number; z: number; y: number; w: number }[];
}

export interface Lake {
  x: number;
  z: number;
  y: number;
  r: number;
}

/** Broad shapes of the land: x, z, radius. Where they add up past a threshold there is ground. */
const MASSES: [number, number, number][] = [
  // The western continent.
  [-190, -60, 430], [-60, -900, 520], [-820, -290, 560], [-1040, -1380, 640], [-1580, 480, 640], [-600, 740, 380],
  [-1150, -820, 520], [-2150, -420, 600], [300, -1500, 380], [-1100, 300, 400], [-2300, 900, 420],
  // The eastern continent.
  [1040, -1420, 540], [980, -330, 400], [1680, 520, 560], [1800, -520, 620], [640, 790, 300], [1180, 720, 360], [2350, -1150, 460], [2350, 250, 400],
  // The southern isle, and islets.
  [0, 1790, 400], [-330, 2080, 280], [330, 2130, 240],
  [-950, 1650, 170], [960, 1640, 190], [2300, 1560, 260], [-2250, 1900, 300], [440, 260, 80], [-130, -2350, 260], [1450, 2350, 220], [-2900, -1700, 200], [2950, -200, 150],
];

/** Islands with a town of their own. */
const ISLES: [number, number][] = [[-130, -2350], [2300, 1560], [-2250, 1900], [1450, 2350]];

/** Mountain ranges: a ridge line, how wide, how high. */
const RANGES: { line: [number, number][]; w: number; h: number }[] = [
  { line: [[-2350, -1050], [-1950, -620], [-1560, -260], [-1420, 160], [-1700, 380]], w: 330, h: 330 },
  { line: [[-2100, 420], [-1850, 800], [-1500, 900]], w: 260, h: 240 },
  { line: [[-560, -1650], [-300, -1300], [260, -1420], [560, -1560]], w: 230, h: 230 },
  { line: [[1500, -1250], [1780, -820], [1960, -260], [2050, 160]], w: 300, h: 320 },
  { line: [[1080, 180], [1240, 40]], w: 170, h: 130 },
  { line: [[-260, 2130], [120, 2150]], w: 150, h: 150 },
];

const CITY_NAMES = ['Tidewatch', 'Kingsferry', 'Saltmere', 'Lanternhaven', 'Highcross', 'Riversend', 'Stonebridge', 'Greywater', 'Oakhollow', 'Farhaven', 'Amberfield', 'Mistral', 'Northmarch', 'Elderford', 'Gullrest', 'Seabright', 'Longstrand', 'Brightwater'];

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** A small binary heap of cell indices ordered by a cost. */
class Heap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, key: number): void {
    const { ids, keys } = this;
    let i = ids.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  /** Key of the item `pop` would return. */
  get top(): number {
    return this.keys[0];
  }
  pop(): number {
    const { ids, keys } = this;
    const out = ids[0];
    const id = ids.pop()!;
    const key = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = id;
      keys[i] = key;
    }
    return out;
  }
}

export class Land {
  /** Ground height on a STEP grid, row by row (z, then x). */
  readonly h = new Float32Array(N * N);
  /** Surface height of rivers and lakes on the same grid; NaN where there are none. */
  readonly water = new Float32Array(N * N).fill(NaN);
  /** What occupies each cell (ROAD, CITY, WATER, REALM). */
  readonly use = new Uint8Array(N * N);
  readonly rivers: River[] = [];
  readonly lakes: Lake[] = [];
  readonly routes: Route[] = [];
  readonly cities: City[] = [];

  private readonly n1 = createNoise2D(seeded(9001));
  private readonly n2 = createNoise2D(seeded(9002));
  private readonly rand = seeded(9003);

  constructor(readonly realms: LandRealm[]) {
    this.raise();
    this.runRivers();
    this.layRoutes();
    this.foundCities();
    this.gradeRoads();
    this.meetRealms();
  }

  // ------------------------------------------------------------------ lookups

  /** Height of the ground (or sea bed) at a world position. Realms answer for their own circles. */
  height(x: number, z: number): number {
    const h = this.sample(this.h, x, z);
    const r = this.realmNear(x, z, APRON);
    return r ? Math.max(h, this.apron(r, x, z)) : h;
  }

  /** Height of whatever you would stand or float on: the ground, a river, a lake or the sea. */
  surface(x: number, z: number): number {
    const i = this.cell(x, z);
    const w = i < 0 ? NaN : this.water[i];
    return Math.max(this.height(x, z), SEA, Number.isNaN(w) ? SEA : w);
  }

  usedAt(x: number, z: number): number {
    const i = this.cell(x, z);
    return i < 0 ? 0 : this.use[i];
  }

  /** How far (0…1) the land is from its own nature toward each realm's, at a point. */
  influence(x: number, z: number): { realm: LandRealm; k: number } {
    let best = this.realms[0];
    let bd = Infinity;
    for (const r of this.realms) {
      const d = Math.hypot(x - r.x, z - r.z) - r.R;
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    return { realm: best, k: 1 - smoothstep(20, 560, bd) };
  }

  /** The ground between a realm's edge and the open land, as a fine-grained skirt. */
  apron(r: LandRealm, x: number, z: number): number {
    const dx = x - r.x;
    const dz = z - r.z;
    const d = Math.hypot(dx, dz) || 1;
    const rim = r.rim(r.x + (dx / d) * r.R, r.z + (dz / d) * r.R);
    const k = smoothstep(0, 1, (d - r.R) / APRON);
    // It ends just under the open land, so the two always overlap.
    const out = this.sample(this.h, r.x + (dx / d) * (r.R + APRON), r.z + (dz / d) * (r.R + APRON)) - 0.25;
    return lerp(rim, out, k);
  }

  noise(x: number, z: number): number {
    return this.n2(x, z);
  }

  private realmNear(x: number, z: number, margin: number): LandRealm | null {
    for (const r of this.realms) {
      const dx = x - r.x;
      const dz = z - r.z;
      const m = r.R + margin;
      if (dx * dx + dz * dz < m * m) return r;
    }
    return null;
  }

  private cell(x: number, z: number): number {
    const i = Math.round((x + HALF) / STEP);
    const j = Math.round((z + HALF) / STEP);
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  }

  private sample(g: Float32Array, x: number, z: number): number {
    const fx = Math.min(N - 1.001, Math.max(0, (x + HALF) / STEP));
    const fz = Math.min(N - 1.001, Math.max(0, (z + HALF) / STEP));
    const i = fx | 0;
    const j = fz | 0;
    const u = fx - i;
    const v = fz - j;
    const k = j * N + i;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + N] * (1 - u) + g[k + N + 1] * u) * v;
  }

  // ------------------------------------------------------------------ the shape of it

  private fbm(x: number, z: number, oct: number): number {
    let s = 0, a = 1, n = 0;
    for (let o = 0; o < oct; o++) {
      s += a * this.n1(x, z);
      n += a;
      a *= 0.5;
      x = x * 2.03 + 17.3;
      z = z * 2.03 - 9.1;
    }
    return s / n;
  }

  /** Above 0 is land; about 1 is deep inland. */
  private mass(x: number, z: number): number {
    let m = 0;
    for (const [cx, cz, r] of MASSES) {
      const d2 = ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
      if (d2 < 6) m += Math.exp(-d2 * 1.15);
    }
    m = Math.min(m, 1.6) - 0.42 + this.fbm(x * 0.0021, z * 0.0021, 4) * 0.26;
    return m - smoothstep(HALF - 640, HALF - 160, Math.max(Math.abs(x), Math.abs(z))) * 3;
  }

  private raw(x: number, z: number): number {
    const m = this.mass(x, z);
    if (m < 0) {
      // Sea bed: a shelf, then the deep.
      return SEA - 1.2 * smoothstep(0, -0.03, m) - 46 * smoothstep(-0.03, -0.38, m) + this.fbm(x * 0.006, z * 0.006, 2) * Math.min(4, -m * 22);
    }
    const inland = smoothstep(0, 0.5, m);
    let h = SEA + 1.2 * smoothstep(0, 0.02, m) + 3 * smoothstep(0.01, 0.09, m) + 24 * inland;
    h += this.fbm(x * 0.0032, z * 0.0032, 4) * 17 * smoothstep(0.03, 0.45, m);
    // Mountains rise out of the hills along their ranges.
    for (const g of RANGES) {
      let d = Infinity;
      for (let i = 1; i < g.line.length; i++) d = Math.min(d, segDist(x, z, g.line[i - 1][0], g.line[i - 1][1], g.line[i][0], g.line[i][1]));
      if (d >= g.w * 1.5) continue;
      const k = Math.exp(-((d / g.w) ** 2) * 2.2) * (1 - smoothstep(g.w * 1.2, g.w * 1.5, d)) * smoothstep(0.02, 0.3, m);
      let ridge = 0, a = 1, f = 0.0027, n = 0;
      for (let o = 0; o < 4; o++) {
        // Rounded a little at the crest, so ridges are edges and not needles.
        const s = this.n2(x * f + o * 31.7, z * f - o * 12.9);
        const v = 1.02 - Math.sqrt(s * s + 0.012);
        ridge += a * v * (o ? 1 : v);
        n += a;
        a *= 0.36;
        f *= 2.1;
      }
      h += g.h * k * (0.18 + 0.95 * (ridge / n));
    }
    return h;
  }

  private raise(): void {
    const h = this.h;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = this.raw(i * STEP - HALF, j * STEP - HALF);
    // The land rises or falls to meet each realm, more gently where it has further to go.
    for (const r of this.realms) {
      const reach = r.R + 620;
      this.each(r.x, r.z, reach, (k, x, z, d) => {
        const dx = x - r.x;
        const dz = z - r.z;
        const e = Math.max(d, 1);
        const rim = r.rim(r.x + (dx / e) * r.R, r.z + (dz / e) * r.R);
        const width = Math.min(560, 150 + Math.abs(h[k] - rim) * 2.4);
        h[k] = lerp(h[k], Math.max(rim, SEA + 3), 1 - smoothstep(r.R + 14, r.R + 14 + width, d));
        if (d < r.R + 12) this.use[k] |= REALM;
      });
    }
  }

  /** Visit every grid point within `reach` of a position. */
  private each(x: number, z: number, reach: number, fn: (k: number, x: number, z: number, d: number) => void): void {
    const i0 = Math.max(0, Math.ceil((x - reach + HALF) / STEP));
    const i1 = Math.min(N - 1, Math.floor((x + reach + HALF) / STEP));
    const j0 = Math.max(0, Math.ceil((z - reach + HALF) / STEP));
    const j1 = Math.min(N - 1, Math.floor((z + reach + HALF) / STEP));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const px = i * STEP - HALF;
        const pz = j * STEP - HALF;
        const d = Math.hypot(px - x, pz - z);
        if (d <= reach) fn(j * N + i, px, pz, d);
      }
    }
  }

  // ------------------------------------------------------------------ rivers

  /**
   * Drain the land: flood it from the sea inwards (lowest first), so every cell learns which
   * neighbour its water leaves by; add up the water; the biggest streams become rivers.
   */
  private runRivers(): void {
    const S = 2; // work on every second grid point
    const M = (N - 1) / S + 1;
    const at = (c: number) => ((c / M) | 0) * S * N + (c % M) * S;
    const down = new Int32Array(M * M).fill(-1);
    const level = new Float32Array(M * M);
    const seen = new Uint8Array(M * M);
    const order: number[] = [];
    const heap = new Heap();
    const near = (c: number, fn: (q: number, diag: boolean) => void) => {
      const i = c % M;
      const j = (c / M) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if ((!di && !dj) || i + di < 0 || j + dj < 0 || i + di >= M || j + dj >= M) continue;
        fn(c + dj * M + di, di !== 0 && dj !== 0);
      }
    };
    for (let c = 0; c < M * M; c++) {
      const k = at(c);
      if (this.h[k] < SEA) seen[c] = 1;
      // Rivers keep a respectful distance from the realms.
      else if (this.realmNear((c % M) * S * STEP - HALF, ((c / M) | 0) * S * STEP - HALF, 46)) seen[c] = 2;
    }
    for (let c = 0; c < M * M; c++) {
      if (seen[c] !== 1) continue;
      near(c, (q) => {
        if (seen[q]) return;
        seen[q] = 3;
        down[q] = c;
        level[q] = this.h[at(q)];
        heap.push(q, level[q]);
      });
    }
    while (heap.size) {
      const c = heap.pop();
      order.push(c);
      near(c, (q, diag) => {
        if (seen[q]) return;
        seen[q] = 3;
        down[q] = c;
        // A pinch of extra cost on diagonals and noise lets rivers wander over flats.
        level[q] = Math.max(level[c] + 0.01, this.h[at(q)]);
        heap.push(q, level[q] + (diag ? 0.35 : 0) + this.n2(q % M, q / M) * 0.8);
      });
    }
    const flow = new Float32Array(M * M);
    for (let o = order.length - 1; o >= 0; o--) {
      const c = order[o];
      // The heights catch the rain.
      flow[c] += 1 + Math.max(0, this.h[at(c)] - 10) * 0.035;
      if (seen[down[c]] === 3) flow[down[c]] += flow[c];
    }
    const mouths = order.filter((c) => seen[down[c]] === 1 && flow[c] > 620).sort((a, b) => flow[b] - flow[a]);
    const taken = new Uint8Array(M * M);
    const chosen: number[] = [];
    for (const c of mouths) {
      if (chosen.length >= 11) break;
      const x = c % M, z = (c / M) | 0;
      if (chosen.some((o) => Math.hypot((o % M) - x, ((o / M) | 0) - z) < 16)) continue;
      chosen.push(c);
    }
    const trace = (start: number, min: number): number[] => {
      const path = [start];
      let c = start;
      for (;;) {
        let best = -1;
        near(c, (q) => {
          if (down[q] === c && seen[q] === 3 && !taken[q] && (best < 0 || flow[q] > flow[best])) best = q;
        });
        if (best < 0 || flow[best] < min) return path;
        path.push(best);
        c = best;
      }
    };
    const add = (path: number[], joins: number | null) => {
      for (const c of path) taken[c] = 1;
      const pts = path.map((c) => ({ x: (c % M) * S * STEP - HALF, z: ((c / M) | 0) * S * STEP - HALF, y: this.h[at(c)], w: Math.min(44, 9 + Math.sqrt(flow[c]) * 0.42) }));
      if (joins !== null) pts.unshift({ x: (joins % M) * S * STEP - HALF, z: ((joins / M) | 0) * S * STEP - HALF, y: this.h[at(joins)], w: pts[0].w });
      else {
        // Out through the surf.
        const c = down[path[0]];
        pts.unshift({ x: (c % M) * S * STEP - HALF, z: ((c / M) | 0) * S * STEP - HALF, y: SEA, w: pts[0].w * 1.5 });
      }
      pts.reverse(); // source first
      let line = pts;
      for (let k = 0; k < 3; k++) line = chaikin(line);
      // Water only ever runs down: cut through whatever stands in the way.
      let y = Infinity;
      for (const p of line) p.y = y = Math.max(SEA + 0.05, Math.min(y, p.y - 1.6));
      this.rivers.push({ points: line });
    };
    for (const m of chosen) {
      const main = trace(m, 240);
      if (main.length < 24) continue;
      add(main, null);
      // Two of its larger tributaries.
      let left = 2;
      for (const c of main) {
        if (!left) break;
        near(c, (q) => {
          if (!left || down[q] !== c || taken[q] || seen[q] !== 3 || flow[q] < 330) return;
          const side = trace(q, 210);
          if (side.length < 14) return;
          add(side, c);
          left--;
        });
      }
    }
    // Lakes: a wide, still place on the slow lower half of the longer rivers.
    for (const r of this.rivers) {
      const p = r.points;
      if (p.length < 330 || this.lakes.length >= 6) continue;
      let best = -1, bs = Infinity;
      for (let i = Math.floor(p.length * 0.3); i < p.length * 0.75; i += 4) {
        if (this.realmNear(p[i].x, p[i].z, 190) || this.lakes.some((l) => Math.hypot(l.x - p[i].x, l.z - p[i].z) < 500)) continue;
        let rough = 0;
        for (let a = 0; a < 8; a++) rough += Math.abs(this.sample(this.h, p[i].x + Math.cos(a * 0.785) * 90, p[i].z + Math.sin(a * 0.785) * 90) - p[i].y);
        if (rough < bs) {
          bs = rough;
          best = i;
        }
      }
      if (best < 0 || bs > 150) continue;
      const lr = 62 + this.rand() * 44;
      this.lakes.push({ x: p[best].x, z: p[best].z, y: p[best].y, r: lr });
      // The river is level with the lake until it leaves it.
      for (let i = 0; i < p.length; i++) {
        const d = Math.hypot(p[i].x - p[best].x, p[i].z - p[best].z);
        if (i > best) p[i].y = Math.min(p[i].y, p[best].y);
        else if (d < lr * 1.3) p[i].y = p[best].y;
      }
    }
    this.carve();
  }

  /** Cut the rivers and lakes into the land and note where their surface is. */
  private carve(): void {
    const { h, water, use } = this;
    // Nearest river point for each cell near one.
    const dist = new Float32Array(N * N).fill(Infinity);
    const lev = new Float32Array(N * N);
    const wid = new Float32Array(N * N);
    for (const r of this.rivers) {
      for (const p of r.points) {
        this.each(p.x, p.z, p.w / 2 + 34, (k, _x, _z, d) => {
          const e = d - p.w / 2;
          if (e < dist[k]) {
            dist[k] = e;
            lev[k] = p.y;
            wid[k] = p.w;
          }
        });
      }
    }
    for (const l of this.lakes) {
      this.each(l.x, l.z, l.r * 1.5 + 40, (k, x, z, d) => {
        const a = Math.atan2(z - l.z, x - l.x);
        const e = d - l.r * (1 + this.n2(Math.cos(a) * 1.3 + l.x, Math.sin(a) * 1.3 + l.z) * 0.38);
        if (e < dist[k]) {
          dist[k] = e;
          lev[k] = l.y;
          wid[k] = 90;
        }
      });
    }
    for (let k = 0; k < h.length; k++) {
      const e = dist[k];
      if (e === Infinity || use[k] & REALM || h[k] < SEA - 2) continue;
      const y = lev[k];
      if (e < 0) {
        const deep = Math.min(6, 1.4 + wid[k] * 0.07) * smoothstep(0, -Math.min(wid[k] / 2, 22), e);
        h[k] = Math.min(h[k], y - 0.5 - deep);
        use[k] |= WATER;
      } else {
        // Banks: never lower than the water, and sloping up to the land behind.
        const bank = Math.max(h[k], y + 0.7);
        h[k] = lerp(y + 0.7, bank, smoothstep(2, 34, e));
        if (e < 8) use[k] |= WATER;
      }
      if (e < 11) water[k] = y;
    }
  }

  // ------------------------------------------------------------------ roads and sea lanes

  /** Find a way between every pair of linked realms: over passes, along valleys, or by sea. */
  private layRoutes(): void {
    const S = 4; // every fourth grid point: 32 m
    const M = (N - 1) / S + 1;
    const cs = S * STEP;
    const pos = (c: number): [number, number] => [(c % M) * cs - HALF, ((c / M) | 0) * cs - HALF];
    const idx = (x: number, z: number) => Math.round((z + HALF) / cs) * M + Math.round((x + HALF) / cs);
    const hh = new Float32Array(M * M);
    const river = new Uint8Array(M * M);
    const owner = new Int16Array(M * M).fill(-1);
    const paved = new Uint8Array(M * M);
    for (let c = 0; c < M * M; c++) {
      const [x, z] = pos(c);
      const k = ((c / M) | 0) * S * N + (c % M) * S;
      hh[c] = this.h[k];
      river[c] = this.use[k] & WATER ? 1 : 0;
      this.realms.forEach((r, i) => Math.hypot(x - r.x, z - r.z) < r.R + 30 && (owner[c] = i));
    }
    const done = new Set<string>();
    // Neighbours first: longer journeys then join roads that are already there.
    const jobs: { a: LandRealm; b: LandRealm; len: number }[] = [];
    for (const a of this.realms) {
      for (const g of a.gates) {
        const key = [a.id, g.to].sort().join('|');
        if (done.has(key)) continue;
        done.add(key);
        const b = this.realms.find((r) => r.id === g.to)!;
        jobs.push({ a, b, len: Math.hypot(a.x - b.x, a.z - b.z) });
      }
    }
    jobs.sort((p, q) => p.len - q.len);
    for (const { a, b } of jobs) {
      const ga = a.gates.find((g) => g.to === b.id)!;
      const gb = b.gates.find((g) => g.to === a.id)!;
      const out = (r: LandRealm, g: { dx: number; dz: number }, d: number): [number, number] => [r.x + g.dx * (r.R + d), r.z + g.dz * (r.R + d)];
      const from = out(a, ga, 62);
      const to = out(b, gb, 62);
      const start = idx(...from);
      const goal = idx(...to);
      const cost = new Float32Array(M * M).fill(Infinity);
      const prev = new Int32Array(M * M).fill(-1);
      const heap = new Heap();
      const [gx, gz] = pos(goal);
      cost[start] = 0;
      heap.push(start, 0);
      while (heap.size) {
        const c = heap.pop();
        if (c === goal) break;
        const ci = c % M;
        const cj = (c / M) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const i = ci + di, j = cj + dj;
          if (i < 1 || j < 1 || i >= M - 1 || j >= M - 1) continue;
          const q = j * M + i;
          if (owner[q] >= 0 && q !== goal && q !== start) continue;
          const run = cs * (di && dj ? Math.SQRT2 : 1);
          const wet = hh[q] < SEA + 0.3;
          const was = hh[c] < SEA + 0.3;
          let step: number;
          if (wet && was) step = run * 0.8;
          else if (wet !== was) step = run + 330; // loading a ship takes time
          else {
            const slope = Math.abs(hh[q] - hh[c]) / run;
            step = run * (1 + (slope * 7) ** 2 + Math.max(0, hh[q] - 70) * 0.01);
            if (river[q]) step += 45;
            if (paved[q]) step *= 0.55;
          }
          const g = cost[c] + step;
          if (g < cost[q] - 1e-3) {
            cost[q] = g;
            prev[q] = c;
            const [qx, qz] = pos(q);
            heap.push(q, g + Math.hypot(qx - gx, qz - gz) * 0.55);
          }
        }
      }
      const cells: number[] = [];
      for (let c = goal; c >= 0; c = prev[c]) cells.push(c);
      cells.reverse();
      for (const c of cells) if (hh[c] >= SEA + 0.3) paved[c] = 1;
      let line = cells.map((c) => {
        const [x, z] = pos(c);
        return { x, z, y: 0, w: 0 };
      });
      // Leave and arrive straight through the gates.
      line[0] = { x: from[0], z: from[1], y: 0, w: 0 };
      line[line.length - 1] = { x: to[0], z: to[1], y: 0, w: 0 };
      line = thin(line);
      for (let k = 0; k < 3; k++) line = chaikin(line);
      const lead = (g: { x: number; z: number }, r: LandRealm, d: { dx: number; dz: number }) => [{ x: g.x, z: g.z, y: 0, w: 0 }, ...[4, 24, 44].map((o) => ({ x: r.x + d.dx * (r.R + o), z: r.z + d.dz * (r.R + o), y: 0, w: 0 }))];
      const all = resample([...lead(ga, a, ga), ...line, ...lead(gb, b, gb).reverse()], 12);
      this.routes.push({ a: a.id, b: b.id, points: this.waysAlong(all) });
    }
  }

  /** Decide which stretches are road, bridge or sea lane. */
  private waysAlong(line: { x: number; z: number }[]): RoutePoint[] {
    const pts: RoutePoint[] = line.map((p) => {
      const sea = this.sample(this.h, p.x, p.z) < SEA + 0.35;
      return { x: p.x, z: p.z, y: 0, way: sea ? 'sea' : this.usedAt(p.x, p.z) & WATER ? 'bridge' : 'road' };
    });
    const runs = (test: (w: Way) => boolean, fix: (from: number, to: number) => void) => {
      for (let i = 0; i < pts.length; ) {
        if (!test(pts[i].way)) {
          i++;
          continue;
        }
        let j = i;
        while (j + 1 < pts.length && test(pts[j + 1].way)) j++;
        fix(i, j);
        i = j + 1;
      }
    };
    // Narrow inlets are bridged rather than sailed, and a spit of sand is no reason to land.
    runs((w) => w === 'sea', (i, j) => {
      if (j - i < 11) for (let k = i; k <= j; k++) pts[k].way = 'bridge';
    });
    runs((w) => w !== 'sea', (i, j) => {
      if (i > 0 && j < pts.length - 1 && j - i < 6) for (let k = i; k <= j; k++) pts[k].way = 'sea';
    });
    return pts;
  }

  // ------------------------------------------------------------------ cities

  /** Ports where roads meet the sea, towns at crossings and along the longer roads. */
  private foundCities(): void {
    const spots: { x: number; z: number; port: boolean; quay: number; score: number }[] = [];
    let capital = false;
    // Fishing towns on the islands no road reaches, on the shore nearest their middle.
    for (const [ix, iz] of ISLES) {
      let best = Infinity, quay = 0;
      for (let a = 0; a < Math.PI * 2; a += 0.26) {
        let o = 0;
        while (o < 400 && this.sample(this.h, ix + Math.cos(a) * o, iz + Math.sin(a) * o) > SEA) o += 8;
        if (o < best) {
          best = o;
          quay = a;
        }
      }
      const back = Math.max(0, best - 66);
      spots.push({ x: ix + Math.cos(quay) * back, z: iz + Math.sin(quay) * back, port: true, quay, score: 0.5 });
    }
    for (const r of this.routes) {
      const p = r.points;
      for (let i = 1; i < p.length; i++) {
        const land = p[i - 1].way !== 'sea';
        if (land === (p[i].way !== 'sea')) continue;
        // Set back from the shore, on the land side.
        const s = land ? -1 : 1;
        const q = p[Math.min(p.length - 1, Math.max(0, i + s * 7))];
        const w = p[Math.min(p.length - 1, Math.max(0, i - s * 5))];
        spots.push({ x: q.x, z: q.z, port: true, quay: Math.atan2(w.z - q.z, w.x - q.x), score: 0 });
      }
      for (let i = 14; i < p.length - 14; i += 3) if (p[i].way === 'road') spots.push({ x: p[i].x, z: p[i].z, port: false, quay: 0, score: 1 + this.roughness(p[i].x, p[i].z) + Math.abs(i / p.length - 0.5) * 6 });
    }
    spots.sort((a, b) => a.score - b.score);
    for (const s of spots) {
      if (this.cities.length >= CITY_NAMES.length) break;
      // The first inland town is the great city of the plains.
      const r = s.port ? 58 : capital ? 62 + this.rand() * 26 : 128;
      if (this.realmNear(s.x, s.z, r + (s.port ? 44 : 70)) || (!s.port && this.roughness(s.x, s.z) > 11)) continue;
      if (this.cities.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < (s.port && c.port ? 380 : 440))) continue;
      if (this.lakes.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < l.r * 1.4 + r)) continue;
      let y = 0, n = 0;
      this.each(s.x, s.z, r * 0.7, (k) => {
        if (this.h[k] > SEA + 0.5 && !(this.use[k] & WATER)) {
          y += this.h[k];
          n++;
        }
      });
      if (n < 60) continue;
      y = Math.max(SEA + 3.4, y / n);
      if (!s.port) capital = true;
      this.cities.push({ name: CITY_NAMES[this.cities.length], x: s.x, z: s.z, y, r, port: s.port, quay: s.quay, near: this.influence(s.x, s.z).realm.id });
      // Level the ground it stands on; leave the water where it is.
      this.each(s.x, s.z, r * 2, (k, _x, _z, d) => {
        if (this.use[k] & WATER || this.h[k] < SEA - 0.2) return;
        this.h[k] = lerp(this.h[k], y, 1 - smoothstep(r * 0.95, r * 1.9, d));
        if (d < r) this.use[k] |= CITY;
      });
    }
  }

  private roughness(x: number, z: number): number {
    let lo = Infinity, hi = -Infinity;
    for (let a = 0; a < 8; a++) {
      const h = this.sample(this.h, x + Math.cos(a * 0.785) * 56, z + Math.sin(a * 0.785) * 56);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return lo < SEA + 1 ? 99 : hi - lo;
  }

  /** Give every road an even grade, and cut or bank the land to carry it. */
  private gradeRoads(): void {
    const near = new Float32Array(N * N).fill(Infinity);
    const grade = new Float32Array(N * N);
    for (const r of this.routes) {
      const p = r.points;
      const ground = (x: number, z: number) => {
        const q = this.realmNear(x, z, 4);
        return q ? (Math.hypot(x - q.x, z - q.z) < q.R ? q.rim(x, z) : this.apron(q, x, z)) : this.sample(this.h, x, z);
      };
      let y = p.map((q) => (q.way === 'sea' ? SEA + 0.1 : ground(q.x, q.z)));
      for (let pass = 0; pass < 10; pass++) {
        y = y.map((v, i) => (p[i].way === 'sea' || i < 5 || i > p.length - 6 ? v : (y[Math.max(0, i - 1)] + v * 2 + y[Math.min(p.length - 1, i + 1)]) / 4));
      }
      // Nothing steeper than a cart can manage.
      const climb = (i: number, from: number) => {
        if (p[i].way !== 'sea') y[i] = Math.min(y[from] + 3.4, Math.max(y[from] - 3.4, y[i]));
      };
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 5; i < p.length - 5; i++) climb(i, i - 1);
        for (let i = p.length - 6; i > 4; i--) climb(i, i + 1);
      }
      // Bridges clear the water, and the road climbs to them.
      p.forEach((q, i) => {
        if (q.way !== 'bridge') return;
        const k = this.cell(q.x, q.z);
        const w = Math.max(SEA, Number.isNaN(this.water[k]) ? SEA : this.water[k]) + 4;
        for (let o = -6; o <= 6; o++) {
          const t = i + o;
          if (t < 5 || t > p.length - 6 || p[t].way === 'sea') continue;
          y[t] = Math.max(y[t], w - Math.max(0, Math.abs(o) - 1) * 0.75);
        }
      });
      p.forEach((q, i) => {
        q.y = y[i];
        if (q.way !== 'road') return;
        this.each(q.x, q.z, 30, (k, _x, _z, d) => {
          if (d < near[k]) {
            near[k] = d;
            grade[k] = y[i];
          }
        });
      });
    }
    for (let k = 0; k < near.length; k++) {
      if (near[k] === Infinity || this.use[k] & (REALM | WATER)) continue;
      this.h[k] = lerp(this.h[k], grade[k] - 0.12, 1 - smoothstep(10, 30, near[k]));
      if (near[k] < 9) this.use[k] |= ROAD;
    }
  }

  /** Under a realm and its skirt the open land drops out of sight. */
  private meetRealms(): void {
    for (const r of this.realms) {
      // The skirt reads the open land at its outer edge, so only sink what lies inside that.
      this.each(r.x, r.z, r.R + APRON - STEP * 1.5, (k, _x, _z, d) => {
        this.h[k] -= 9 * (1 - smoothstep(r.R + APRON - 30, r.R + APRON - STEP * 1.5, d));
      });
    }
  }
}

type LinePoint = { x: number; z: number; y: number; w: number };

/** Corner cutting: a smooth curve that stays near its points. */
function chaikin(p: LinePoint[]): LinePoint[] {
  if (p.length < 3) return p;
  const out = [p[0]];
  const mix = (a: LinePoint, b: LinePoint, t: number) => ({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t) });
  for (let i = 0; i < p.length - 1; i++) {
    if (i > 0) out.push(mix(p[i], p[i + 1], 0.25));
    if (i < p.length - 2) out.push(mix(p[i], p[i + 1], 0.75));
  }
  out.push(p[p.length - 1]);
  return out;
}

/** Drop two of every three points: grid paths zigzag, the thinned ones don't. */
function thin(p: LinePoint[]): LinePoint[] {
  return p.filter((_, i) => i === 0 || i === p.length - 1 || i % 3 === 0);
}

function resample(p: { x: number; z: number }[], step: number): { x: number; z: number }[] {
  const out = [{ x: p[0].x, z: p[0].z }];
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let ax = p[i - 1].x, az = p[i - 1].z;
    let d = Math.hypot(p[i].x - ax, p[i].z - az);
    while (d >= left && d > 0) {
      const t = left / d;
      ax += (p[i].x - ax) * t;
      az += (p[i].z - az) * t;
      out.push({ x: ax, z: az });
      d -= left;
      left = step;
    }
    left -= d;
  }
  const e = p[p.length - 1];
  const l = out[out.length - 1];
  if (Math.hypot(e.x - l.x, e.z - l.z) > step * 0.4) out.push({ x: e.x, z: e.z });
  else Object.assign(l, { x: e.x, z: e.z });
  return out;
}
