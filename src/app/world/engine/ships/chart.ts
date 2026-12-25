/**
 * The sea chart: which water is deep enough to sail, and the way across it to anywhere. For each
 * destination the whole sea is measured once (steps to get there from every cell); a ship then
 * only has to follow the numbers down, however far away it is. No three.js.
 */

const NONE = 65535;

export class Chart {
  private readonly open: Uint8Array;
  private readonly ways = new Map<number, Uint16Array>();
  readonly n: number;

  /** `deep` says whether a square of side `cell` centred on a point is all navigable water. */
  constructor(readonly size: number, readonly cell: number, deep: (x: number, z: number) => boolean) {
    this.n = Math.round(size / cell);
    this.open = new Uint8Array(this.n * this.n);
    // Keep off the very edge of the world.
    for (let j = 2; j < this.n - 2; j++) for (let i = 2; i < this.n - 2; i++) this.open[j * this.n + i] = deep(this.at(i), this.at(j)) ? 1 : 0;
  }

  private at(i: number): number {
    return (i + 0.5) * this.cell - this.size / 2;
  }

  private index(x: number, z: number): number {
    const i = Math.floor((x + this.size / 2) / this.cell);
    const j = Math.floor((z + this.size / 2) / this.cell);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }

  sailable(x: number, z: number): boolean {
    const k = this.index(x, z);
    return k >= 0 && this.open[k] === 1;
  }

  /** Whether a straight course between two points stays in deep water. */
  clear(ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let i = 0; i <= n; i++) if (!this.sailable(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  }

  /** The nearest navigable point (cell centre) to a place, searching outward. */
  nearest(x: number, z: number, reach = 600): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null;
    let bd = reach * reach;
    const c = this.n;
    const r = Math.ceil(reach / this.cell);
    const ci = Math.floor((x + this.size / 2) / this.cell);
    const cj = Math.floor((z + this.size / 2) / this.cell);
    for (let j = Math.max(0, cj - r); j <= Math.min(c - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(c - 1, ci + r); i++) {
        if (!this.open[j * c + i]) continue;
        const d = (this.at(i) - x) ** 2 + (this.at(j) - z) ** 2;
        if (d < bd) {
          bd = d;
          best = { x: this.at(i), z: this.at(j) };
        }
      }
    }
    return best;
  }

  /** Steps to a destination from everywhere (measured on first use). */
  private way(k: number): Uint16Array {
    let w = this.ways.get(k);
    if (w) return w;
    w = new Uint16Array(this.open.length).fill(NONE);
    const queue = new Int32Array(this.open.length);
    let head = 0;
    let tail = 0;
    w[k] = 0;
    queue[tail++] = k;
    while (head < tail) {
      const c = queue[head++];
      for (const d of [1, -1, this.n, -this.n]) {
        const q = c + d;
        if (this.open[q] && w[q] === NONE) {
          w[q] = w[c] + 1;
          queue[tail++] = q;
        }
      }
    }
    this.ways.set(k, w);
    return w;
  }

  reachable(ax: number, az: number, bx: number, bz: number): boolean {
    const a = this.index(ax, az);
    const b = this.index(bx, bz);
    return a >= 0 && b >= 0 && !!this.open[b] && this.way(b)[a] !== NONE;
  }

  /**
   * Where to steer from (x, z) to get to the navigable point (tx, tz): the farthest point a few
   * cells along the way that can be sailed to directly. Null if there is no way.
   */
  steer(x: number, z: number, tx: number, tz: number): { x: number; z: number } | null {
    const goal = this.index(tx, tz);
    let k = this.index(x, z);
    if (goal < 0 || k < 0 || !this.open[goal]) return null;
    // Clipped a corner into the shallows: back out first.
    if (!this.open[k]) return this.nearest(x, z, this.cell * 3);
    const w = this.way(goal);
    if (w[k] === NONE) return null;
    let out: { x: number; z: number } = { x: tx, z: tz };
    if (w[k] <= 1) return out;
    for (let s = 0; s < 9 && w[k] > 0; s++) {
      let next = k;
      // Diagonals too, where both sides are open.
      for (const d of [1, -1, this.n, -this.n]) if (w[k + d] < w[next]) next = k + d;
      for (const a of [1, -1]) for (const b of [this.n, -this.n]) if (this.open[k + a] && this.open[k + b] && this.open[k + a + b] && w[k + a + b] < w[next]) next = k + a + b;
      k = next;
      const p = { x: this.at(k % this.n), z: this.at(Math.floor(k / this.n)) };
      if (s > 0 && !this.clear(x, z, p.x, p.z)) break;
      out = p;
    }
    return out;
  }
}
