/**
 * The open country between the realms, as somewhere people can be. To everyone in it, it is one
 * more realm (they walk, fight and fall by the same rules), only that its ground is the land's own
 * (land.ts), its solid things are the trees, and nobody lives there.
 */
import * as THREE from 'three';
import { APRON, CITY, type Land, REALM, SEA, SIZE } from './land';
import { type Reachable, Realm, type Theme } from './realm';
import { type Point, Trails } from './trails';
import { SPAN, tileOf, trees } from './woods';

/** How deep anybody wades: rivers are forded, not walked under. */
const WADE = 0.9;
/** Steepest slope anybody crosses the border by. */
const STEEP = 0.95;

/** A way out of a realm that is not a gate: over the border and into the open. */
export interface Postern {
  realm: Realm;
  /** Just inside the border, and the first open ground beyond it. */
  inner: THREE.Vector3;
  outer: Point;
  /** The patch of joined-up country it opens on (trails.ts). */
  country: number;
}

export class Wilds extends Realm {
  override readonly isWilds = true;
  private readonly wooded = new Set<number>();
  private known: Trails | null = null;
  private outs: Postern[] | null = null;

  constructor(private readonly land: Land, private readonly realms: readonly Realm[]) {
    super({
      // (It has no theme of its own: nothing is ever built here.)
      id: 'wilds' as Theme, name: 'the Wilds', subtitle: 'The open country', color: 0x9ab87a, css: '#b4cf90',
      center: new THREE.Vector3(), was: new THREE.Vector3(), radius: SIZE / 2, discipline: null, seed: 7,
    });
  }

  /** Paths over open country. Worked out when first asked for. */
  get trails(): Trails {
    return (this.known ??= new Trails(this.land.h, this.land.use));
  }

  // (The Realm constructor asks for heights before there is a land to have any.)
  override height(x: number, z: number): number {
    if (!this.land) return 0;
    return this.inside(x, z)?.height(x, z) ?? Math.max(this.land.height(x, z), this.land.surface(x, z) - WADE);
  }

  override footing(x: number, z: number): number {
    return this.inside(x, z)?.footing(x, z) ?? this.height(x, z);
  }

  /** The realm whose border a point is within. */
  private inside(x: number, z: number): Realm | null {
    for (const r of this.realms) if ((x - r.center.x) ** 2 + (z - r.center.z) ** 2 < r.radius * r.radius) return r;
    return null;
  }

  override contains(x: number, z: number): boolean {
    return !(this.land.usedAt(x, z) & (CITY | REALM)) && this.land.height(x, z) > SEA + 0.5;
  }

  /** Out here there is always somewhere to walk to. */
  override get reach(): Reachable {
    return { has: () => true, nearest: (x, z) => ({ x, z }) };
  }

  override groundColor(): THREE.Color {
    return DUST.clone();
  }

  /** Make the trees near a point solid. They stand where the landscape draws them. */
  tend(x: number, z: number): void {
    for (const [dx, dz] of [[-40, -40], [40, -40], [-40, 40], [40, 40]]) {
      const i = tileOf(x + dx);
      const j = tileOf(z + dz);
      const key = i * 1000 + j;
      if (this.wooded.has(key) || i < 0 || j < 0 || i >= SIZE / SPAN || j >= SIZE / SPAN) continue;
      this.wooded.add(key);
      for (const t of trees(this.land, i, j)) this.obstacles.add(t.x, t.z, 0.38 * t.size);
    }
  }

  /** Every way out of a realm over dry ground that is not too steep. */
  posterns(): readonly Postern[] {
    return (this.outs ??= this.realms.flatMap((r) => this.waysOut(r)));
  }

  private waysOut(r: Realm): Postern[] {
    const out: Postern[] = [];
    for (let k = 0; k < 40; k++) {
      const [dx, dz] = [Math.cos((k / 40) * Math.PI * 2), Math.sin((k / 40) * Math.PI * 2)];
      const at = (d: number): Point => ({ x: r.center.x + dx * d, z: r.center.z + dz * d });
      const inner = at(r.walkRadius - 3);
      if (r.obstacles.blocked(inner.x, inner.z, 1) || !r.reach.has(inner.x, inner.z) || r.gates.some((g) => Math.hypot(g.pos.x - inner.x, g.pos.z - inner.z) < 12)) continue;
      const end = r.radius + APRON + 14;
      let ok = true;
      let y = r.height(inner.x, inner.z);
      for (let d = r.walkRadius; d <= end && ok; d += 3) {
        const p = at(d);
        const h = r.height(p.x, p.z);
        ok = h > SEA + 0.8 && Math.abs(h - y) < STEEP * 3 && !(this.land.usedAt(p.x, p.z) & CITY);
        y = h;
      }
      const outer = ok && this.trails.near(at(end).x, at(end).z, 1);
      if (outer) out.push({ realm: r, inner: new THREE.Vector3(inner.x, r.height(inner.x, inner.z), inner.z), outer, country: this.trails.country(outer.x, outer.z) });
    }
    return out;
  }

  /** The way out of a realm nearest a point, onto a given patch of country (or any). */
  postern(r: Realm, to: Point, country = 0): Postern | null {
    let best: Postern | null = null;
    let bd = Infinity;
    for (const p of this.posterns()) {
      if (p.realm !== r || (country && p.country !== country)) continue;
      const d = Math.hypot(p.outer.x - to.x, p.outer.z - to.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
}

const DUST = new THREE.Color(0x7a7058);
