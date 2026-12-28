/**
 * Trouble in the open country: camps of outlaws and nests of Hollow glass, each held by a squad
 * that guards a hoard, and old places worth the walk. Their guards are only there in the flesh
 * while somebody is near enough to meet them. Now and then a squad sets out on foot and comes down
 * on a realm. Cleared lairs lie empty for a while, and then somebody moves in again.
 */
import * as THREE from 'three';
import type { Actor } from '../actor';
import type { Ctx } from '../ctx';
import { model } from '../drawing/models';
import { painted, Sculpt, shining } from '../drawing/shape';
import { CITY, REALM, ROAD, SIZE, WATER } from '../land/land';
import type { Realm } from '../land/realm';
import { lengthOf, type Point } from '../land/trails';
import type { Postern, Wilds } from '../land/wilds';
import { pick, seeded } from '../maths';
import type { Simulation } from '../sim';
import { edged } from './glass';
import type { Hollow } from './hollow';
import { Pack, type PackOrder } from './packs';
import { chooseSquad, type HollowKind, MIGHT, muster, outlaws, squad, SQUADS } from './squads';

/** Metres at which people, and the observer, bring a lair's guards out. */
const NEAR = 150;
const SEEN = 240;
/** Metres at which guards notice somebody. */
const ALERT = 46;
const CAMPS = ['Crow Dell', 'The Gallows Camp', 'Redcap Den', 'Wolfsgrin', 'Cutpurse Hollow', 'Rook’s Rest'];
const GLASS = ['Shardfall', 'The Weeping Rib', 'Nightwound', 'The Cold Tooth', 'Blackglass Barrow', 'The Splinter'];
const SIGHTS = ['The Old Watchers', 'Starfall', 'The Drowned Pillars', 'The Sleeping King', 'Lantern Rock', 'The Lonely Door', 'The Nine Sisters'];

export interface Site {
  name: string;
  pos: THREE.Vector3;
  /** The realm it is nearest to on foot, by which way out of it, and the way there. */
  near: Realm;
  from: Postern;
  way: Point[];
  /** Metres of that way. */
  far: number;
}

export interface Lair extends Site {
  id: number;
  camp: boolean;
  /** Which squad holds it (squads.ts), and how strong. */
  squad: string;
  might: number;
  /** Coins to be had. */
  hoard: number;
  /** Universe time at which somebody moves in again (0: it is held now). */
  back: number;
  /** Who is left of the guard while nobody is near. */
  roster: HollowKind[];
  pack: Guard | null;
  quiet: number;
  body: THREE.Group;
  /** What is only there while it is held: the banner, the hoard, the fire. */
  held: THREE.Group;
}

export interface Sight extends Site {
  id: number;
  /** Universe time before which there is nothing new to be found. */
  bareUntil: number;
  body: THREE.Group;
}

export type SavedLair = [squad: string, might: number, hoard: number, back: number];

/** Those who hold a lair: each has a place in it, and none goes far from there. */
export class Guard extends Pack {
  private readonly posts = new Map<Hollow, THREE.Vector3>();

  constructor(realm: Realm, home: THREE.Vector3) {
    super(realm, home);
    this.spawning = false;
  }

  post(h: Hollow, i: number, n: number): void {
    const a = (i / n) * Math.PI * 2 + 0.7;
    const r = i === 0 ? 3 : 5 + (i % 3) * 2.4;
    const p = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
    p.y = this.realm.height(p.x, p.z);
    this.posts.set(h, p);
  }

  override order(h: Hollow): PackOrder {
    // Whoever shoots at them from afar is gone after, but nobody is chased across the country.
    return { point: this.posts.get(h) ?? this.home, focus: this.focus, leash: h.hurtT < 5 ? 75 : ALERT, heal: h.hurtT > 8 };
  }

  override update(ctx: Ctx, dt: number): void {
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].alive) this.members.splice(i, 1);
    this.thinkT -= dt;
    if (this.thinkT > 0) return;
    this.thinkT = 0.6;
    this.focus = nearestPerson(ctx.sim, this.realm, this.home, ALERT + 8);
  }
}

/** A squad on the march, from its lair to a realm. */
class Column extends Pack {
  i = 0;
  legT = 0;

  constructor(realm: Realm, home: THREE.Vector3, readonly way: Point[], readonly to: Postern) {
    super(realm, home);
    this.spawning = false;
  }

  override order(h: Hollow): PackOrder {
    const p = this.way[Math.min(this.i, this.way.length - 1)];
    const k = this.members.indexOf(h);
    this.goal.set(p.x + Math.cos(k * 2.4) * 2.2, 0, p.z + Math.sin(k * 2.4) * 2.2);
    return { point: this.goal, focus: null, leash: h.hurtT < 5 ? 60 : 26, heal: false };
  }

  override update(_ctx: Ctx, dt: number): void {
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].alive) this.members.splice(i, 1);
    this.legT += dt;
    if (this.i >= this.way.length - 1) return;
    const p = this.way[this.i];
    const there = this.members.filter((m) => Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < 8).length;
    if (there >= Math.ceil(this.members.length * 0.6) || this.legT > 50) {
      this.i++;
      this.legT = 0;
    }
  }
}

function nearestPerson(sim: Simulation, realm: Realm, at: THREE.Vector3, range: number): Actor | null {
  let best: Actor | null = null;
  let bd = range * range;
  for (const p of sim.people) {
    if (!p.alive || p.hidden || p.realm !== realm) continue;
    const d = p.pos.distanceToSquared(at);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

export class Lairs {
  /** Off in training runs. */
  on = false;
  readonly list: Lair[] = [];
  readonly sights: Sight[] = [];
  readonly stats = { cleared: 0, marches: 0 };
  private readonly marches: { column: Column; pack: Pack | null; lair: Lair }[] = [];
  private marchAt = 0;
  private lookT = 0;
  private saved: unknown = null;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation, private readonly wilds: Wilds) {}

  // ------------------------------------------------------------ laying out

  /** Choose where everything is: the same places every time for the same land. */
  settle(): void {
    if (this.list.length) return;
    const rand = seeded(9241);
    const taken: Point[] = [];
    const names = [...CAMPS, ...GLASS];
    const nearest = this.sim.grounded;
    for (let n = 0; n < CAMPS.length + GLASS.length; n++) {
      const site = this.find(nearest[(n * 4 + 1) % nearest.length], rand, taken, 100, 330, 150);
      if (site) this.list.push(this.found({ ...site, name: names[n] }, n, n < CAMPS.length));
    }
    for (let n = 0; n < SIGHTS.length; n++) {
      const site = this.find(nearest[(n * 3 + 2) % nearest.length], rand, taken, 130, 420, 110);
      if (site) this.sights.push(this.raise({ ...site, name: SIGHTS[n] }, n, rand));
    }
    this.marchAt = this.sim.time + 150 + Math.random() * 200;
    this.restore();
  }

  private find(r: Realm, rand: () => number, taken: Point[], min: number, max: number, apart: number): Omit<Site, 'name'> | null {
    const { land } = this.sim;
    const { trails } = this.wilds;
    for (let i = 0; i < 90; i++) {
      const a = rand() * Math.PI * 2;
      const d = r.radius + min + rand() * (max - min);
      const [x, z] = [r.center.x + Math.cos(a) * d, r.center.z + Math.sin(a) * d];
      const country = trails.country(x, z);
      if (!country || Math.abs(x) > SIZE / 2 - 60 || Math.abs(z) > SIZE / 2 - 60) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < apart) || land.cities.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 90)) continue;
      if (this.sim.grounded.some((q) => Math.hypot(q.center.x - x, q.center.z - z) < q.radius + 90)) continue;
      // Level enough to camp on, and clear of roads and streams.
      const h = land.height(x, z);
      let fit = true;
      for (let k = 0; k < 8 && fit; k++) {
        const [px, pz] = [x + Math.cos((k / 8) * Math.PI * 2) * 12, z + Math.sin((k / 8) * Math.PI * 2) * 12];
        fit = Math.abs(land.height(px, pz) - h) < 3.6 && !(land.usedAt(px, pz) & (ROAD | CITY | WATER | REALM));
      }
      const from = fit ? this.wilds.postern(r, { x, z }, country) : null;
      const way = from && trails.route(from.outer, { x, z });
      if (!way) continue;
      const far = lengthOf(from.outer, way);
      if (far > max * 2.2) continue;
      taken.push({ x, z });
      return { pos: new THREE.Vector3(x, h, z), near: r, from, way, far };
    }
    return null;
  }

  private found(site: Site, id: number, camp: boolean): Lair {
    const body = new THREE.Group();
    const held = new THREE.Group();
    body.add(held);
    body.position.copy(site.pos);
    this.ctx.scene.add(body);
    if (camp) this.pitch(site, body, held, id);
    else this.grow(site, body, held, id);
    const l: Lair = { ...site, id, camp, squad: '', might: 0, hoard: 0, back: 0, roster: [], pack: null, quiet: 0, body, held };
    this.occupy(l, 0.6);
    return l;
  }

  /** Somebody moves in. */
  private occupy(l: Lair, k = 1): void {
    l.squad = l.camp ? 'outlaws' : chooseSquad(2 + this.sim.rifts.opened * k).id;
    l.might = l.squad === 'court' ? 30 : 11 + Math.random() * 13 + Math.min(6, this.sim.rifts.opened * 0.1);
    l.hoard = Math.round((l.camp ? 14 : 9) + l.might * 1.5 + Math.random() * 12) + (l.squad === 'court' ? 60 : 0);
    l.back = 0;
    l.roster = this.fill(l);
    l.held.visible = true;
  }

  private fill(l: Lair): HollowKind[] {
    return l.camp ? outlaws(l.might) : muster(squad(l.squad), l.might);
  }

  // ------------------------------------------------------------- scenery

  /** Height of the ground at a spot in a site, from the site's own. */
  private drop(s: Site, x: number, z: number): number {
    return this.wilds.height(s.pos.x + x, s.pos.z + z) - s.pos.y;
  }

  /** Put parts from the library together into one shape. */
  private assemble(s: Site, parts: [name: string, color: number, x: number, z: number, yaw: number, scale: number, y?: number, solid?: number][]): Sculpt {
    const out = new Sculpt();
    for (const [name, color, x, z, yaw, scale, y = 0, solid = 0] of parts) {
      const geo = model(name);
      if (geo) out.add(geo.clone(), color, [x, this.drop(s, x, z) + y, z], [0, yaw, 0], scale);
      if (solid) this.wilds.obstacles.add(s.pos.x + x, s.pos.z + z, solid);
    }
    return out;
  }

  private pitch(s: Site, body: THREE.Group, held: THREE.Group, id: number): void {
    const rand = seeded(id * 71 + 5);
    const hide = [0x8a6a48, 0x74583e, 0x6a6048][id % 3];
    const parts: Parameters<Lairs['assemble']>[1] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 1.5 + 0.5 + rand() * 0.2;
      const [x, z] = [Math.cos(a) * 9.5, Math.sin(a) * 9.5];
      const yaw = Math.atan2(-x, -z) + (rand() - 0.5) * 0.4;
      const k = 0.85 + rand() * 0.25;
      parts.push(['camp_tent', new THREE.Color(hide).multiplyScalar(0.8 + rand() * 0.4).getHex(), x, z, yaw, k, 0, 2.1], ['camp_poles', 0x4a3524, x, z, yaw, k]);
    }
    const last = s.way[s.way.length - 2] ?? s.from.outer;
    const open = Math.atan2(last.z - s.pos.z, last.x - s.pos.x);
    for (let i = 0; i < 13; i++) {
      // A ring of stakes, open where the path comes in.
      const a = open + ((i + 2) / 16) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * 15.5, Math.sin(a) * 15.5];
      parts.push(['camp_palisade', i % 2 ? 0x5a4230 : 0x66503a, x, z, Math.PI / 2 - a, 1.5, 0, 0]);
      for (const t of [-2.2, 0, 2.2]) this.wilds.obstacles.add(s.pos.x + x - Math.sin(a) * t, s.pos.z + z + Math.cos(a) * t, 0.9);
    }
    parts.push(['camp_cage', 0x3a2c20, 5.2, -5.6, 0, 1, 0, 1], ['crate', 0x7a5c3c, -5, 5.4, 0.4, 1, 0, 0.8], ['crate', 0x6a4e34, -6.1, 5.9, 1.1, 0.8, 0, 0.7], ['barrel', 0x5c4028, -4.4, 6.6, 0, 0.9, 0, 0.6], ['brazier', 0x2c2a2a, 0, 0, 0, 1.3, 0, 0.8], ['camp_pole', 0x4a3524, 1.6, 4.4, 0.4, 1.1, 0, 0.2]);
    body.add(painted(this.assemble(s, parts).build()));
    const red = [0x8a1c1c, 0x2a2a30, 0x7a4a14][id % 3];
    held.add(painted(this.assemble(s, [['camp_banner', red, 1.6, 4.4, 0.4, 1.1], ['camp_chest', 0x5a3a20, 2.6, 6.2, -2.6, 1]]).build()));
    const glow = new Sculpt();
    const gold = model('camp_gold');
    if (gold) glow.add(gold.clone(), 0xffc040, [2.6, this.drop(s, 2.6, 6.2), 6.2], [0, -2.6, 0], 1, 0.9);
    for (let i = 0; i < 5; i++) glow.rod(0, 0.2, 0.8 + (i % 3) * 0.3, i % 2 ? 0xff7a20 : 0xffb040, [Math.cos(i * 2.4) * 0.24, this.drop(s, 0, 0) + 1.6, Math.sin(i * 2.4) * 0.24], [Math.sin(i) * 0.2, 0, Math.cos(i) * 0.2], 6, 2.6);
    held.add(shining(glow.build()));
  }

  private grow(s: Site, body: THREE.Group, held: THREE.Group, id: number): void {
    const rand = seeded(id * 53 + 11);
    const put = (name: string, x: number, z: number, yaw: number, k: number, solid: number) => {
      const geo = model(name);
      if (!geo) return;
      const m = edged(geo);
      m.position.set(x, this.drop(s, x, z), z);
      m.rotation.y = yaw;
      m.scale.setScalar(k);
      body.add(m);
      if (solid) this.wilds.obstacles.add(s.pos.x + x, s.pos.z + z, solid);
    };
    put('hollow_obelisk', 0, 0, rand() * 6, 1.5, 1.6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + rand();
      const [x, z] = [Math.cos(a) * 11, Math.sin(a) * 11];
      put('hollow_arch', x, z, Math.PI / 2 - a, 1.1, 0);
      for (const t of [-3.4, 3.4]) this.wilds.obstacles.add(s.pos.x + x - Math.sin(a) * t, s.pos.z + z + Math.cos(a) * t, 0.7);
    }
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2;
      const r = 6 + rand() * 11;
      put('nest_thorn', Math.cos(a) * r, Math.sin(a) * r, rand() * 6, 1.4 + rand() * 1.6, 0.7);
    }
    held.add(painted(this.assemble(s, [['camp_chest', 0x2a2430, 2.6, 2.4, -2.4, 1]]).build()));
    const glow = new Sculpt();
    const gold = model('camp_gold');
    if (gold) glow.add(gold.clone(), 0xffc040, [2.6, this.drop(s, 2.6, 2.4), 2.4], [0, -2.4, 0], 1, 0.9);
    for (let i = 0; i < 5; i++) glow.gem(0.3 + (i % 3) * 0.12, 0xff2a4a, [Math.cos(i * 1.26) * 3, this.drop(s, 0, 0) + 0.6 + (i % 2) * 1.6, Math.sin(i * 1.26) * 3], [0.6, 1.8, 0.6], [i, i * 2, 0], 2.6);
    held.add(shining(glow.build()));
  }

  private raise(site: Site, id: number, rand: () => number): Sight {
    const body = new THREE.Group();
    body.position.copy(site.pos);
    const stone = 0x7c7a70;
    const parts: Parameters<Lairs['assemble']>[1] = [];
    const ring = (name: string, n: number, r: number, k: number, solid: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        parts.push([name, new THREE.Color(stone).multiplyScalar(0.85 + rand() * 0.3).getHex(), Math.cos(a) * r, Math.sin(a) * r, Math.PI / 2 - a, k * (0.8 + rand() * 0.4), -0.3, solid]);
      }
    };
    const glow = new Sculpt();
    if (id === 1 || id === 4) {
      parts.push(['crystal', 0x9ab4e0, 0, 0, 0, 6, -0.4, 1.6], ['crystal', 0x88a0d0, 3, 1.4, 1, 3.4, -0.3, 1], ['crystal', 0x7890c4, -2.2, 2.6, 2, 2.6, -0.3, 0.8]);
      ring('rock1', 7, 8, 1.6, 1.2);
      for (let i = 0; i < 9; i++) glow.gem(0.16, id === 1 ? 0x9ad0ff : 0xffc060, [Math.cos(i * 0.7) * (3 + (i % 3)), 1 + (i % 4) * 0.8, Math.sin(i * 0.7) * (3 + (i % 3))], [0.7, 1.5, 0.7], [i, 0, i], 2.8);
    } else if (id === 2) {
      ring('ruin_column', 8, 7, 4.2, 0.8);
      parts.push(['ruin_capital', stone, 2, 1, 0.6, 1.2, 0, 0.8]);
    } else if (id === 3) {
      parts.push(['stone_sword', 0x8a8c94, 0, 0, 0.4, 7, 0, 1.4]);
      ring('rock0', 6, 6, 1.4, 1.1);
    } else ring('standing_stone', id === 6 ? 9 : id === 5 ? 2 : 7, id === 5 ? 2.2 : 7.5, id === 5 ? 1.7 : 1.25, 0.8);
    body.add(painted(this.assemble(site, parts).build()));
    if (!glow.empty) body.add(shining(glow.build()));
    this.ctx.scene.add(body);
    return { ...site, id, bareUntil: 0, body };
  }

  // --------------------------------------------------------------- living

  update(dt: number): void {
    if (!this.on) return;
    this.settle();
    const { sim, ctx } = this;
    this.lookT -= dt;
    const look = this.lookT <= 0;
    if (look) this.lookT = 0.5;
    for (const l of this.list) {
      if (look) this.watch(l);
      l.pack?.update(ctx, dt);
      if (l.pack && !l.pack.members.length) this.cleared(l);
      if (l.back && sim.time > l.back) this.occupy(l);
      if (!l.back && l.camp && l.body.visible && Math.random() < dt * 5 && l.pos.distanceTo(ctx.camera.position) < 200) {
        ctx.smoke.emit({ pos: l.pos.clone().setY(l.pos.y + 2.4), count: 1, spread: 0.3, speed: 0.3, vel: RISE, color: 0x4a4644, size: 0.6, sizeEnd: 2.6, life: 3, drag: 0.4 });
      }
    }
    if (look) for (const s of this.sights) s.body.visible = s.pos.distanceTo(ctx.camera.position) < 750;
    this.march(dt);
  }

  /** Bring the guards out when somebody comes near, and let them fade again when nobody is. */
  private watch(l: Lair): void {
    const { sim, ctx } = this;
    const cam = l.pos.distanceTo(ctx.camera.position);
    l.body.visible = cam < 750;
    if (l.back) return;
    const near = cam < SEEN || !!nearestPerson(sim, this.wilds, l.pos, NEAR);
    if (near) {
      l.quiet = 0;
      if (l.pack || !l.roster.length) return;
      this.wilds.tend(l.pos.x, l.pos.z);
      const pack = (l.pack = new Guard(this.wilds, l.pos));
      l.roster.forEach((k, i) => {
        const h = sim.spawnHollow(k, this.wilds, l.pos.clone(), pack, true);
        pack.post(h, i, l.roster.length);
        h.pos.copy(pack.order(h).point!);
      });
      return;
    }
    if (!l.pack || (l.quiet += 0.5) < 25) return;
    l.roster = l.pack.members.map((m) => m.kind);
    for (const m of l.pack.members) m.vanish();
    l.hoard += l.pack.loot;
    l.pack = null;
  }

  private cleared(l: Lair): void {
    l.hoard += l.pack!.loot;
    l.pack = null;
    l.roster = [];
    l.back = this.sim.time + 500 + Math.random() * 600;
    l.held.visible = false;
    this.stats.cleared++;
    this.sim.ventures.won(l);
  }

  /** How strong whoever holds it is now. */
  strength(l: Lair): number {
    return (l.pack ? l.pack.members.map((m) => m.kind) : l.roster).reduce((n, k) => n + MIGHT[k], 0);
  }

  // -------------------------------------------------------------- marches

  private march(dt: number): void {
    const { sim } = this;
    if (sim.time > this.marchAt) {
      this.marchAt = sim.time + 260 + Math.random() * 260;
      this.setOut();
    }
    for (let i = this.marches.length - 1; i >= 0; i--) {
      const m = this.marches[i];
      const { column } = m;
      const r = column.to.realm;
      column.update(this.ctx, dt);
      for (let k = column.members.length - 1; k >= 0; k--) {
        const h = column.members[k];
        if (r.distToCenter(h.pos) > r.walkRadius - 2) continue;
        // Over the border: from here on they are a pack like any other.
        if (!m.pack) {
          m.pack = sim.society.newPack(r, column.to.inner);
          m.pack.mode = 'hunt';
          sim.event('rift', `${m.lair.camp ? 'Outlaws from' : 'Hollow from'} ${m.lair.name} have come down on ${r.def.name}`, '#ff4a64', r);
          sim.ping(h.center, 11, h, r);
          sim.society.campaigns.onRift(r);
        }
        column.members.splice(k, 1);
        h.realm = r;
        h.pack = m.pack;
        m.pack.members.push(h);
      }
      if (column.members.length || m.pack?.members.length) {
        if (m.pack) m.pack.spawning = column.members.length > 0;
        continue;
      }
      if (m.pack) {
        m.pack.spawning = false;
        sim.event('victory', `${r.def.name} threw back the raiders from ${m.lair.name}`, '#7dffb0', r);
      }
      this.marches.splice(i, 1);
    }
  }

  /** A squad leaves its lair for the nearest realm. */
  private setOut(): void {
    const { sim } = this;
    if (this.marches.length || sim.hollow.length > 40) return;
    const ready = this.list.filter((l) => !l.back && !l.pack && !sim.besieged(l.near) && l.squad !== 'court');
    if (!ready.length) return;
    const l = pick(ready);
    const way = [...l.way].reverse().slice(1);
    way.push(l.from.outer, { x: l.from.inner.x, z: l.from.inner.z }, { x: l.near.center.x, z: l.near.center.z });
    const column = new Column(this.wilds, l.pos, way, l.from);
    const might = 7 + Math.random() * 6;
    const band = l.camp ? outlaws(might) : muster(squad(l.squad), might);
    band.forEach((k, i) => {
      const at = l.pos.clone();
      at.x += Math.cos(i * 2.4) * 4;
      at.z += Math.sin(i * 2.4) * 4;
      at.y = this.wilds.height(at.x, at.z);
      sim.spawnHollow(k, this.wilds, at, column, true);
    });
    this.marches.push({ column, pack: null, lair: l });
    this.stats.marches++;
  }

  /** Those on the march, for the map. */
  get columns(): THREE.Vector3[] {
    return this.marches.flatMap((m) => (m.column.members[0] ? [m.column.members[0].pos] : []));
  }

  /** Make the trees along the way solid for everyone out there. */
  tend(): void {
    for (const m of this.marches) for (const h of m.column.members) this.wilds.tend(h.pos.x, h.pos.z);
  }

  // ---------------------------------------------------------- persistence

  save(): SavedLair[] | undefined {
    if (!this.list.length) return undefined;
    return this.list.map((l) => [l.squad, +l.might.toFixed(1), Math.round(l.hoard), Math.round(l.back)]);
  }

  /** Called before the places are laid out: kept until then. */
  load(saved: unknown): void {
    this.saved = saved;
  }

  private restore(): void {
    if (!Array.isArray(this.saved)) return;
    this.list.forEach((l, i) => {
      const s = (this.saved as unknown[])[i] as Partial<SavedLair> | undefined;
      if (!Array.isArray(s) || !(l.camp || SQUADS.some((q) => q.id === s[0])) || ![s[1], s[2], s[3]].every((v) => Number.isFinite(v))) return;
      if (!l.camp) l.squad = s[0]!;
      l.might = Math.max(4, Math.min(30, s[1]!));
      l.hoard = Math.max(0, Math.min(PURSE_OF_LAIR, s[2]!));
      l.back = Math.max(0, s[3]!);
      l.held.visible = !l.back;
      l.roster = l.back ? [] : this.fill(l);
    });
    this.saved = null;
  }
}

const PURSE_OF_LAIR = 400;
const RISE = new THREE.Vector3(0, 1.3, 0);
