/**
 * Skyships: each faction flies one between the realms it holds and the Nexus, carrying what one
 * realm has to spare to whichever is shortest of it. Take a realm and its supply line comes with
 * it; a faction with nothing left has its ship laid up.
 */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import { FACTIONS, type FactionDef } from '../society/factions';
import type { Realm } from '../land/realm';
import { painted, shape, shining, type Sculpt } from '../drawing/shape';
import { RES, type Res } from '../society/resources';

const PACE = 30;
/** Height over a realm when moored, and least height over the land on the way. */
const MOORED = 36;
const CLEAR = 85;
const STAY = 26;
const LOAD = 14;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

function skyship(s: Sculpt, f: FactionDef): void {
  const wood = 0x6a4a30;
  const brass = 0xc09040;
  // The envelope: panels in the faction's colours, ribs and a brass nose.
  const R = 5.2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    s.add(new THREE.SphereGeometry(1, 3, 14, a, Math.PI / 6), i % 3 === 0 ? f.trim : i % 3 === 1 ? f.color : new THREE.Color(f.color).lerp(new THREE.Color(0xf0e8d8), 0.25), [0, 0, 0], [Math.PI / 2, 0, 0], [R, 14, R]);
  }
  for (const [z, r] of [[-8, 4.3], [0, 5.25], [8, 4.3]]) s.ring(r, 0.13, brass, [0, 0, z], [0, 0, 0], 1, 26);
  s.rod(0.15, 0.9, 2.4, brass, [0, 0, 14.6], [Math.PI / 2, 0, 0], 10);
  // Fins.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    s.box([0.16, 4.6, 4.8], f.trim, [Math.sin(a) * 4.4, Math.cos(a) * 4.4, -11.2], [0, 0, -a]).box([0.2, 1, 5.4], brass, [Math.sin(a) * 6.8, Math.cos(a) * 6.8, -11.6], [0, 0, -a]);
  }
  // The gondola, slung beneath.
  s.box([3, 1.5, 11], wood, [0, -8, 0]).box([3.4, 0.2, 11.6], brass, [0, -7.2, 0]).box([2.3, 1.1, 9.4], 0x4a3222, [0, -9.2, 0]).rod(0, 1.7, 3.4, wood, [0, -8.1, 7.1], [Math.PI / 2, Math.PI / 4, 0], 4);
  s.box([2.4, 1.9, 3], wood, [0, -6.3, -3.4]).box([2.8, 0.18, 3.5], f.color, [0, -5.3, -3.4]);
  for (const x of [-1, 1]) {
    for (const z of [-5, 0, 5]) s.tube([[x * 1.5, -7.2, z], [x * 2.7, -5.6, z], [x * 3.6, -3.7, z]], 0.06, 0x2a2018, 4);
    s.rod(0.7, 0.7, 1.7, brass, [x * 2.7, -8.2, -4.2], [Math.PI / 2, 0, 0], 10);
    s.cloth(1.7, 3.4, 0.2, f.color, [x * 1.56, -7.3, 2.6], [0, Math.PI / 2, 0]);
  }
  for (const [x, z] of [[0.8, 3.4], [-0.7, 1.4], [0.5, -0.4]]) s.rod(0.16, 0.26, 1.2, f.color, [x, -6.6, z], [0, 0, 0], 7).ball(0.18, 0xc89068, [x, -5.8, z], 1, 1, 7);
}

function lamps(s: Sculpt, f: FactionDef): void {
  for (const x of [-1, 1]) {
    s.ball(0.3, 0xffd890, [x * 1.6, -6.6, 5.6], 1, 3, 7).ball(0.24, f.color, [x * 1.5, -7, -5.6], 1, 4, 7);
    for (const z of [-3, 0, 3]) s.box([0.08, 0.5, 0.6], 0xffd890, [x * 1.53, -7.9, z], [0, 0, 0], 1.8);
  }
}

export class Skyship {
  readonly group = new THREE.Group();
  readonly pos = this.group.position;
  readonly props: THREE.Mesh[] = [];
  yaw = 0;
  at: Realm | null = null;
  to: Realm | null = null;
  stay = STAY * Math.random();
  speed = 0;
  cargo: { kind: Res; amount: number } | null = null;

  constructor(readonly faction: FactionDef) {
    this.group.add(painted(shape(`sky-${faction.id}`, (s) => skyship(s, faction))), shining(shape(`sky-${faction.id}-lamps`, (s) => lamps(s, faction))));
    for (const x of [-1, 1]) {
      const p = painted(shape('sky-prop', (s) => {
        for (let i = 0; i < 4; i++) s.box([0.4, 2.1, 0.1], 0xc8b080, [Math.sin((i / 4) * Math.PI * 2) * 1.05, Math.cos((i / 4) * Math.PI * 2) * 1.05, 0], [0.4 * (i % 2 ? 1 : -1), 0, -(i / 4) * Math.PI * 2]);
        s.ball(0.24, 0xc09040);
      }));
      p.position.set(x * 2.7, -8.2, -5.2);
      this.props.push(p);
      this.group.add(p);
    }
  }

  get activity(): string {
    if (!this.group.visible) return 'Laid up';
    const load = this.cargo ? ` with ${Math.round(this.cargo.amount)} ${this.cargo.kind}` : '';
    return this.to ? `Bound for ${this.to.def.name}${load}` : `Moored over ${this.at?.def.name ?? 'the Nexus'}`;
  }
}

export class Skyships {
  readonly ships: Skyship[] = [];
  delivered = 0;

  constructor(private readonly ctx: Ctx) {
    FACTIONS.forEach((f) => {
      const s = new Skyship(f);
      const home = ctx.sim.realmById(f.homes[0]) ?? ctx.sim.nexus;
      s.at = home;
      this.berth(home, s, _v);
      s.pos.copy(_v);
      ctx.scene.add(s.group);
      this.ships.push(s);
    });
  }

  /** Where a ship moors over a realm: off to one side, clear of the shrine's beam and each other. */
  private berth(r: Realm, s: Skyship, out: THREE.Vector3): THREE.Vector3 {
    const a = FACTIONS.indexOf(s.faction) * 1.26 + r.def.seed;
    const d = r.radius * 0.5;
    return out.set(r.center.x + Math.cos(a) * d, r.center.y + MOORED, r.center.z + Math.sin(a) * d);
  }

  update(dt: number): void {
    const { sim } = this.ctx;
    const f = sim.society.factions;
    for (const s of this.ships) {
      const mine = sim.realms.filter((r) => f.holder(r.def.id) === s.faction);
      if (!s.to && !mine.length) {
        s.group.visible = false;
        continue;
      }
      if (s.to) this.fly(s, dt);
      else {
        this.berth(s.at!, s, _v);
        s.pos.lerp(_v, Math.min(1, dt * 0.5));
        s.stay -= dt;
        if (s.stay <= 0) this.depart(s, mine);
      }
      s.group.rotation.set(0, s.yaw, Math.sin(this.ctx.time * 0.5 + s.yaw) * 0.025, 'YXZ');
      const cam = s.pos.distanceTo(this.ctx.camera.position);
      s.group.visible = cam < 2800;
      if (cam < 700) for (const p of s.props) p.rotation.z += dt * (4 + s.speed * 0.5);
    }
  }

  /** Take on whatever this realm has most to spare, and go where it is needed most. */
  private depart(s: Skyship, mine: Realm[]): void {
    const { sim } = this.ctx;
    const here = sim.society.tribeOf(s.at!);
    const others = mine.filter((r) => r !== s.at);
    let best: { to: Realm; kind: Res; score: number } | null = null;
    // Only their own stores: the Nexus is a port of call, not a larder.
    if (mine.includes(s.at!)) {
      for (const to of others) {
        for (const kind of RES) {
          const spare = here.surplus(kind);
          const need = sim.society.tribeOf(to).need(kind);
          if (spare > 6 && need > 0.15 && (!best || spare * need > best.score)) best = { to, kind, score: spare * need };
        }
      }
    }
    if (best) {
      const amount = here.take(best.kind, Math.min(LOAD, here.surplus(best.kind)));
      s.cargo = { kind: best.kind, amount };
      s.to = best.to;
      this.hoist(s, s.at!);
    } else {
      const next = others.length && Math.random() < 0.75 ? others : [sim.nexus, ...others].filter((r) => r !== s.at);
      s.to = next.length ? next[Math.floor(Math.random() * next.length)] : mine[0];
    }
    if (s.to === s.at) {
      s.to = null;
      s.stay = STAY;
    }
  }

  private fly(s: Skyship, dt: number): void {
    const { sim } = this.ctx;
    this.berth(s.to!, s, _v);
    const dx = _v.x - s.pos.x;
    const dz = _v.z - s.pos.z;
    const d = Math.hypot(dx, dz);
    const turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - s.yaw), Math.cos(Math.atan2(dx, dz) - s.yaw));
    s.yaw += Math.max(-0.35, Math.min(0.35, turn)) * dt * 1.4;
    const want = Math.min(PACE, 2 + d * 0.14) * Math.max(0.15, Math.cos(Math.min(1.4, Math.abs(turn))));
    s.speed += (want - s.speed) * Math.min(1, dt * 0.5);
    s.pos.x += Math.sin(s.yaw) * s.speed * dt;
    s.pos.z += Math.cos(s.yaw) * s.speed * dt;
    // Climb early for high ground ahead, and come down only on the approach.
    let floor = -Infinity;
    for (const k of [0, 90, 200, 330]) if (k < d) floor = Math.max(floor, sim.heightAt(s.pos.x + Math.sin(s.yaw) * k, s.pos.z + Math.cos(s.yaw) * k, s.pos.y) + CLEAR);
    const y = d < 150 ? _v.y : Math.max(floor, _v.y);
    s.pos.y += Math.max(-7, Math.min(9, (y - s.pos.y) * 0.5)) * dt;
    if (d > 7) return;
    s.at = s.to;
    s.to = null;
    s.stay = STAY + Math.random() * 14;
    s.speed = 0;
    if (!s.cargo) return;
    // Taken by an enemy while the ship was in the air: the cargo stays aboard for the next stop.
    if (sim.society.factions.holder(s.at!.def.id) !== s.faction) return;
    const t = sim.society.tribeOf(s.at!);
    t.add(s.cargo.kind, s.cargo.amount);
    this.delivered += s.cargo.amount;
    this.hoist(s, s.at!);
    if (Math.random() < 0.4) sim.event('travel', `A skyship of the ${s.faction.name} brought ${Math.round(s.cargo.amount)} ${s.cargo.kind} to the ${t.name}`, s.faction.css, s.at);
    s.cargo = null;
  }

  /** A lift of light between the ship and the ground as cargo goes up or down. */
  private hoist(s: Skyship, r: Realm): void {
    if (s.pos.distanceTo(this.ctx.camera.position) > 500) return;
    _w.set(s.pos.x, r.height(s.pos.x, s.pos.z), s.pos.z);
    this.ctx.fx.beam(_v.copy(s.pos).setY(s.pos.y - 9), _w, s.faction.color, 0.7, 2.2, 1.6);
    this.ctx.fx.ring(_w, s.faction.color, 5, 1);
  }

  dispose(): void {
    for (const s of this.ships) s.group.removeFromParent();
  }
}
