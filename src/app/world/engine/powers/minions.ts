import * as THREE from 'three';
import type { Ctx } from '../ctx';
import { Actor } from '../actor';
import type { Person } from '../people/people';
import { disposeShared, glowMat } from '../drawing/effects';
import { model } from '../drawing/models';

export type MinionKind = 'illusion' | 'wolf' | 'bear';

export interface MinionOpts {
  owner: Person;
  kind: MinionKind;
  name: string;
  /** Visual; becomes a child of the minion's group. */
  body: THREE.Object3D;
  /** Fades the visual (illusions); called with 0..1 opacity. */
  fade?(k: number): void;
  /** Walk/idle animation. */
  animate?(t: number, speed: number, attack: number): void;
  hp: number;
  life: number;
  speed: number;
  damage: number;
  reach: number;
  attackEvery: number;
  radius: number;
  height: number;
  color: number;
  /** Hollow prefer targets with a lower score; illusions are irresistible (0.3). */
  taunt: number;
  /** Optional custom attack (default: a melee hit). */
  attack?(ctx: Ctx, m: Minion, t: Actor): void;
}

/** A summoned creature or illusion that fights for its owner for a while. */
export class Minion extends Actor {
  readonly team = 'people' as const;
  name: string;
  radius: number;
  height: number;
  readonly kind: MinionKind;
  readonly owner: Person;
  life: number;
  readonly taunt: number;
  private readonly o: MinionOpts;
  private target: Actor | null = null;
  private retarget = 0;
  private atk = 0.4;
  private swingT = 0;
  private t = Math.random() * 10;
  private readonly prev = new THREE.Vector3();
  private readonly maxLife: number;
  gone = false;

  constructor(ctx: Ctx, o: MinionOpts, at: THREE.Vector3) {
    super(o.owner.realm);
    this.o = o;
    this.owner = o.owner;
    this.kind = o.kind;
    this.name = o.name;
    this.radius = o.radius;
    this.height = o.height;
    this.maxHp = this.hp = o.hp;
    this.life = this.maxLife = o.life;
    this.taunt = o.taunt;
    this.group.add(o.body);
    this.pos.copy(at);
    this.pos.y = this.realm.height(at.x, at.z);
    this.yaw = o.owner.yaw;
    if (o.kind !== 'illusion') this.attachHpBar(o.color, o.height + 0.4);
    o.owner.summons++;
    ctx.scene.add(this.group);
    this.syncVisual(ctx.camera);
    ctx.glow.emit({ pos: this.center, count: 40, spread: o.radius, speed: 3, color: o.color, size: 0.4, life: 0.6, intensity: 3 });
    ctx.fx.ring(this.pos, o.color, o.radius * 3 + 1.5, 0.5);
  }

  update(ctx: Ctx, dt: number): void {
    if (!this.alive) return;
    this.t += dt;
    this.life -= dt;
    const owner = this.owner;
    if (this.life <= 0 || !owner.alive || owner.inTransit || owner.realm !== this.realm) {
      this.die(ctx);
      return;
    }
    this.prev.copy(this.pos);
    this.physics(ctx, dt);
    if (!this.alive) return;
    this.swingT = Math.max(0, this.swingT - dt * 4);
    this.atk -= dt;
    if (!this.held && this.stun <= 0 && !this.airborne) {
      this.retarget -= dt;
      if (this.retarget <= 0 || !this.target || !this.target.alive || this.target.hidden) {
        this.retarget = 0.5;
        this.target = ctx.sim.nearestEnemy(owner, this.center, 32);
      }
      const t = this.target;
      if (t) {
        const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
        if (d > this.o.reach * 0.8) this.moveToward(t.pos, this.o.speed, dt, 8);
        else this.faceToward(t.pos, dt, 10);
        if (d < this.o.reach + t.radius && this.atk <= 0) {
          this.atk = this.o.attackEvery * (0.85 + Math.random() * 0.3);
          this.swingT = 1;
          if (this.o.attack) this.o.attack(ctx, this, t);
          else {
            const k = t.center.clone().sub(this.center).setY(0).normalize().multiplyScalar(4).setY(1.2);
            ctx.sim.hurt(t, this.o.damage, owner, { color: '#' + new THREE.Color(this.o.color).getHexString(), knock: k });
            if (this.pos.distanceTo(ctx.camera.position) < 60) {
              ctx.glow.emit({ pos: t.center, count: 10, speed: 3, color: this.o.color, size: 0.35, life: 0.4, intensity: 3 });
              ctx.sfx.play('slash', t.center, 0.35);
            }
          }
        }
      } else if (owner.pos.distanceTo(this.pos) > 5) {
        this.moveToward(owner.pos, this.o.speed * 0.8, dt, 6);
      }
      this.pos.y = this.realm.height(this.pos.x, this.pos.z);
    }
    const speed = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z) / Math.max(dt, 1e-4);
    const seen = this.onScreen(ctx, 3);
    this.group.visible = seen;
    if (seen) this.o.animate?.(this.t, speed, this.swingT);
    // Fade in, flicker out at the end of its life.
    const k = Math.min(1, (this.maxLife - this.life) * 3) * (this.life < 1 ? (Math.sin(this.t * 30) > 0 ? this.life : this.life * 0.3) : 1);
    this.o.fade?.(k);
    this.syncVisual(ctx.camera);
  }

  /** Called by the simulation when killed, and on expiry. */
  die(ctx: Ctx): void {
    if (this.gone) return;
    this.alive = false;
    this.gone = true;
    this.hp = 0;
    this.owner.summons = Math.max(0, this.owner.summons - 1);
    ctx.glow.emit({ pos: this.center, count: 50, spread: this.radius, speed: 3, color: this.o.color, color2: 0xffffff, size: 0.4, life: 0.8, intensity: 3, gravity: -1, sprite: 'shard' });
    if (this.pos.distanceTo(ctx.camera.position) < 60) ctx.sfx.play('dismiss', this.center, 0.4);
    ctx.scene.remove(this.group);
    disposeShared(this.group);
  }
}

// ------------------------------------------------------------------ bodies

/** A loping spirit wolf built from glowing low-poly shapes. */
export function wolfBody(color: number): Pick<MinionOpts, 'body' | 'animate'> {
  const g = new THREE.Group();
  const spirit = new THREE.MeshStandardMaterial({ color: 0x0a1a10, emissive: color, emissiveIntensity: 1.6, roughness: 0.4, transparent: true, opacity: 0.85, flatShading: true });
  const head0 = model('wolf_head');
  const body = new THREE.Mesh(model('wolf_body') ?? new THREE.BoxGeometry(0.42, 0.42, 1.1), spirit);
  body.position.y = 0.75;
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0, 0.95, 0.6);
  g.add(head);
  head.add(new THREE.Mesh(head0 ?? new THREE.BoxGeometry(0.34, 0.32, 0.36), spirit));
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.26), spirit);
  snout.position.set(0, -0.06, 0.28);
  if (!head0) head.add(snout);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 4), spirit);
    ear.position.set(0.11 * s, 0.22, -0.05);
    if (!head0) head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), glowMat(0xffffff, 4));
    eye.position.set(0.09 * s, 0.05, head0 ? 0.135 : 0.18);
    head.add(eye);
  }
  // The modelled tail trails along -z from its root; the cone is tipped over to point back.
  const tail0 = model('wolf_tail');
  const tail = new THREE.Mesh(tail0 ?? new THREE.ConeGeometry(0.09, 0.6, 5), spirit);
  tail.position.set(0, tail0 ? 0.87 : 0.9, tail0 ? -0.55 : -0.7);
  tail.rotation.x = tail0 ? 0 : -2.2;
  g.add(tail);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[-0.14, 0.38], [0.14, 0.38], [-0.14, -0.38], [0.14, -0.38]]) {
    const leg = new THREE.Mesh(model('wolf_leg') ?? new THREE.BoxGeometry(0.1, 0.6, 0.1).translate(0, -0.3, 0), spirit);
    leg.position.set(x, 0.62, z);
    g.add(leg);
    legs.push(leg);
  }
  return {
    body: g,
    animate(t, speed, attack) {
      const run = Math.min(1, speed / 6);
      legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 14 + (i % 2 ? 0 : Math.PI) + (i > 1 ? 0.6 : 0)) * 0.8 * run));
      body.position.y = 0.75 + Math.abs(Math.sin(t * 14)) * 0.06 * run;
      head.rotation.x = -attack * 0.6;
      head.position.z = 0.6 + attack * 0.2;
      tail.rotation[tail0 ? 'y' : 'z'] = Math.sin(t * 8) * 0.4;
    },
  };
}

/** A towering spirit bear. */
export function bearBody(color: number): Pick<MinionOpts, 'body' | 'animate'> {
  const g = new THREE.Group();
  const spirit = new THREE.MeshStandardMaterial({ color: 0x0a1a10, emissive: color, emissiveIntensity: 1.3, roughness: 0.5, transparent: true, opacity: 0.88, flatShading: true });
  const body0 = model('bear_body');
  const head0 = model('bear_head');
  const body = new THREE.Mesh(body0 ?? new THREE.DodecahedronGeometry(1, 0), spirit);
  if (!body0) body.scale.set(1.1, 1, 1.5);
  body.position.y = 1.7;
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0, 2.2, 1.45);
  g.add(head);
  head.add(new THREE.Mesh(head0 ?? new THREE.DodecahedronGeometry(0.55, 0), spirit));
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.4), spirit);
  snout.position.set(0, -0.12, 0.5);
  if (!head0) head.add(snout);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 4), spirit);
    ear.position.set(0.38 * s, 0.42, -0.05);
    if (!head0) head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), glowMat(0xffffff, 4));
    eye.position.set(0.2 * s, 0.1, 0.45);
    head.add(eye);
  }
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[-0.55, 0.8], [0.55, 0.8], [-0.55, -0.8], [0.55, -0.8]]) {
    const leg = new THREE.Mesh(model('bear_leg') ?? new THREE.BoxGeometry(0.42, 1.3, 0.42).translate(0, -0.65, 0), spirit);
    leg.position.set(x, 1.35, z);
    g.add(leg);
    legs.push(leg);
  }
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 6, 24), glowMat(color, 3));
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 0.6;
  head.add(crown);
  g.traverse((o) => (o.castShadow = true));
  return {
    body: g,
    animate(t, speed, attack) {
      const run = Math.min(1, speed / 4);
      legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 7 + (i % 2 ? 0 : Math.PI) + (i > 1 ? 0.5 : 0)) * 0.6 * run));
      // Rear up when attacking.
      g.rotation.x = -attack * 0.5;
      head.rotation.x = Math.sin(t * 2) * 0.05;
      crown.rotation.z = t;
    },
  };
}
