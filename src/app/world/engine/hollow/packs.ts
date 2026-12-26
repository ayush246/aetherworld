/**
 * A Hollow pack: musters at its rift, hunts the weak and the isolated, pulls back to heal when
 * outmatched, drains stockpiles and crystals for essence, and with enough of it raises a nest.
 */
import * as THREE from 'three';
import type { Actor } from '../actor';
import type { Ctx } from '../ctx';
import type { Hollow } from './hollow';
import type { Realm } from '../land/realm';
import { type Res, ResourceNode } from '../society/resources';
import type { Society } from '../society/society';
import { owned, type Tribe } from '../society/tribe';

/** Essence a pack must gather to raise a nest. */
const NEST_ESSENCE = 20;

const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

export type PackMode = 'muster' | 'hunt' | 'regroup' | 'siphon' | 'nest';

export interface PackOrder {
  /** Somewhere to be (null: hunt freely). */
  point: THREE.Vector3 | null;
  /** The prey the pack is converging on. */
  focus: Actor | null;
  /** Ignore prey farther than this while holding the point. */
  leash: number;
  heal: boolean;
}

export class Pack {
  readonly members: Hollow[] = [];
  mode: PackMode = 'muster';
  modeT = 0;
  essence = 0;
  /** Coins taken from people. */
  loot = 0;
  spawning = true;
  focus: Actor | null = null;
  nest: Hollow | null = null;
  readonly goal = new THREE.Vector3();
  protected thinkT = 0;
  private regroupCd = 0;
  private drainNoted = false;
  private siphonTarget: ResourceNode | Tribe | null = null;
  private nestT = 0;

  constructor(readonly realm: Realm, readonly home: THREE.Vector3) {
    this.goal.copy(home);
  }

  get alive(): boolean {
    return this.members.length > 0 || (!!this.nest && this.nest.alive);
  }

  /** People gone bad, rather than Hollow. */
  get outlaws(): boolean {
    return this.members.length > 0 && this.members[0].isOutlaw;
  }

  leader(): Hollow | null {
    let best: Hollow | null = null;
    for (const m of this.members) if (!best || m.maxHp > best.maxHp || (m.maxHp === best.maxHp && m.hp > best.hp)) best = m;
    return best;
  }

  order(h: Hollow): PackOrder {
    const lead = this.leader();
    switch (this.mode) {
      case 'muster':
        return { point: this.home, focus: null, leash: 14, heal: false };
      case 'regroup': {
        const p = lead && lead !== h ? lead.pos : this.goal;
        return { point: p, focus: null, leash: 5, heal: true };
      }
      case 'siphon':
        return { point: this.goal, focus: null, leash: 14, heal: false };
      case 'nest':
        return { point: h === lead ? this.goal : lead?.pos ?? this.goal, focus: null, leash: 12, heal: false };
      default:
        return { point: null, focus: this.focus, leash: 18, heal: false };
    }
  }

  update(ctx: Ctx, dt: number, society: Society): void {
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].alive) this.members.splice(i, 1);
    this.modeT += dt;
    this.regroupCd -= dt;
    if (this.nest && !this.nest.alive) this.nest = null;
    if (this.nest) this.tendNest(ctx, dt, society);
    if (this.mode === 'siphon' && this.members.length) this.drain(ctx, dt, society);
    this.thinkT -= dt;
    if (this.thinkT > 0 || !this.members.length) return;
    this.thinkT = 0.5 + Math.random() * 0.3;

    // Where the pack is, how strong it is, and what stands against it.
    const c = _v.set(0, 0, 0);
    let strength = 0;
    for (const m of this.members) {
      c.add(m.pos);
      strength += (m.hp / 170) * (m.great ? 1.3 : 1);
    }
    c.multiplyScalar(1 / this.members.length);
    const centroid = c.clone();
    let threat = 0;
    for (const p of ctx.sim.people) {
      if (!p.alive || p.hidden || p.realm !== this.realm || !p.isWielder) continue;
      if (p.pos.distanceToSquared(centroid) < 32 * 32) threat += (p.hp / 170) * (p.kind === 'mentor' ? 2.2 : 1.1) * (1 + 0.08 * society.tribeOf(p.home).arms);
    }
    for (const t of society.towersIn(this.realm)) if (t.built && t.pos.distanceToSquared(centroid) < 40 * 40) threat += 0.8;

    const set = (m: PackMode) => {
      if (this.mode !== m) {
        this.mode = m;
        this.modeT = 0;
        society.stats.packModes[m] = (society.stats.packModes[m] ?? 0) + 1;
      }
    };

    if (this.mode === 'regroup') {
      if (this.modeT > 12 || strength > threat * 1.25) set('hunt');
      return;
    }
    if (this.mode === 'muster') {
      if (!(this.spawning && this.members.length < 4 && this.modeT < 25)) set('hunt');
      return;
    }
    // Outmatched: fall back toward the leader (or the nest) and knit together.
    if (this.members.length >= 2 && threat > strength * 1.35 && this.regroupCd <= 0) {
      this.regroupCd = 35;
      const lead = this.leader()!;
      const away = new THREE.Vector3();
      for (const p of ctx.sim.people) {
        if (p.alive && !p.hidden && p.realm === this.realm && p.isWielder && p.pos.distanceToSquared(centroid) < 32 * 32) away.add(_s.copy(centroid).sub(p.pos).setY(0).normalize());
      }
      away.setY(0).normalize().multiplyScalar(22);
      this.goal.copy(this.nest ? this.nest.pos : lead.pos).add(away);
      this.clampToRealm(this.goal);
      set('regroup');
      return;
    }
    // Rich in essence: raise a nest.
    if (!this.nest && !this.outlaws && this.essence >= NEST_ESSENCE && this.members.length >= 3 && society.nestCount() < 3 && !society.nestIn(this.realm)) {
      if (this.mode !== 'nest') {
        this.goal.copy(society.nestSite(this.realm));
        set('nest');
      }
      const lead = this.leader()!;
      if (lead.pos.distanceTo(this.goal) < 5 && this.modeT > 6) {
        this.essence -= NEST_ESSENCE;
        this.nest = society.raiseNest(ctx, this);
        set('hunt');
      } else if (this.modeT > 45) set('hunt');
      return;
    }
    if (this.mode === 'nest') return;
    // Already feeding and nobody threatening: keep at it a while.
    if (this.mode === 'siphon' && this.siphonTarget && this.modeT < 25 && threat < strength * 0.6) return;
    // Prey: the weak, the isolated, the unguarded, near enough to reach.
    let best: Actor | null = null;
    let bs = Infinity;
    for (const p of ctx.sim.people) {
      if (!p.alive || p.hidden || p.realm !== this.realm) continue;
      const d = p.pos.distanceTo(centroid);
      if (d > 110) continue;
      let guards = 0;
      for (const q of ctx.sim.people) if (q !== p && q.alive && q.isWielder && q.realm === this.realm && q.pos.distanceToSquared(p.pos) < 15 * 15) guards++;
      const s = d * (1 + guards * 0.6) * (p.kind === 'citizen' ? 0.6 : 1) * (0.5 + p.hp / p.maxHp);
      if (s < bs) {
        bs = s;
        best = p;
      }
    }
    // Easy prey is hunted; well-guarded or distant prey is left for later while the pack feeds.
    if (best && (bs < 45 || this.mode !== 'hunt' || this.modeT < 20 || threat > strength * 0.6)) {
      this.focus = best;
      set('hunt');
      return;
    }
    // Nobody easy about: feed on crystals, fruit and stockpiles.
    if (this.mode !== 'siphon' || !this.siphonTarget) {
      const t = society.siphonTarget(this.realm, centroid);
      if (t) {
        this.focus = null;
        this.siphonTarget = t;
        this.goal.copy(t instanceof ResourceNode ? t.pos : t.stockpile);
        this.drainNoted = false;
        set('siphon');
      } else {
        this.focus = best;
        set('hunt');
      }
    }
  }

  private drain(ctx: Ctx, dt: number, society: Society): void {
    const t = this.siphonTarget;
    if (!t) return;
    let near = 0;
    for (const m of this.members) if (m.pos.distanceToSquared(this.goal) < 8 * 8) near++;
    if (!near) return;
    const amount = near * 0.5 * dt;
    let got: number;
    if (t instanceof ResourceNode) {
      got = t.drain(amount);
      if (t.amount < 0.5) this.siphonTarget = null;
    } else {
      const r: Res = t.store.aether >= 1 ? 'aether' : t.store.food >= 1 ? 'food' : t.store.wood >= 1 ? 'wood' : 'stone';
      got = t.take(r, amount);
      if (got > 0 && !this.drainNoted) {
        this.drainNoted = true;
        ctx.sim.event('rift', this.outlaws ? `Outlaws are plundering the ${owned(t.name)} stores` : `The Hollow are draining the ${owned(t.name)} stores`, '#ff4a64', this.realm);
        ctx.sim.ping(t.stockpile, 6, null, this.realm);
      }
      if (got <= 0) this.siphonTarget = null;
    }
    this.essence += got;
    society.stats.drained += got;
    if (got > 0 && Math.random() < dt * 6) {
      const m = this.members[Math.floor(Math.random() * this.members.length)];
      ctx.glow.emit({ pos: this.goal.clone().setY(this.goal.y + 1), count: 1, vel: m.center.clone().sub(this.goal).setY(1), speed: 0.3, color: 0xff2a4a, size: 0.35, life: 0.8, intensity: 3, drag: 0, sprite: 'star' });
    }
    if (!this.siphonTarget) this.mode = 'hunt';
  }

  /** A nest breeds Hollow for its pack while it stands. */
  private tendNest(ctx: Ctx, dt: number, society: Society): void {
    this.nestT -= dt;
    if (this.nestT > 0) return;
    this.nestT = 38 + Math.random() * 14;
    const alive = ctx.sim.hollow.filter((h) => h.alive && h.kind !== 'nest' && !h.realm.isWilds).length;
    if (this.members.length >= 6 || alive >= 48) return;
    const n = this.nest!;
    const a = Math.random() * Math.PI * 2;
    const p = n.pos.clone().add(new THREE.Vector3(Math.cos(a) * 4, 0, Math.sin(a) * 4));
    p.y = this.realm.height(p.x, p.z);
    ctx.sim.spawnHollow(Math.random() < 0.5 ? 'wisp' : 'sentinel', this.realm, p, this);
    society.stats.nestSpawns++;
    if (this.mode === 'muster') this.mode = 'hunt';
  }

  private clampToRealm(p: THREE.Vector3): void {
    const r = this.realm;
    const d = r.distToCenter(p);
    const max = r.walkRadius - 8;
    if (d > max) {
      p.x = r.center.x + ((p.x - r.center.x) / d) * max;
      p.z = r.center.z + ((p.z - r.center.z) / d) * max;
    }
    p.y = r.height(p.x, p.z);
  }
}

