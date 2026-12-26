import * as THREE from 'three';
import type { Ctx } from '../ctx';
import { Actor, turn } from '../actor';
import type { Realm } from '../land/realm';
import { glowMat } from '../drawing/effects';
import { model } from '../drawing/models';
import { covered, glassBody, OutlawBody, type Parts, poseGlass } from './bodies';
import { core as coreAt, coreMat, edged, G, RED, shard, shellMat } from './glass';
import type { Pack } from './packs';
import type { Person } from '../people/people';
import { type HollowKind, OUTLAWS, type Outlaw } from './squads';

export type { HollowKind } from './squads';

/** Big enough to be news, and to shake the ground when they fall. */
const GREAT: ReadonlySet<HollowKind> = new Set<HollowKind>(['brute', 'nest', 'tyrant', 'captain']);
/** Those who stand off and shoot: how near they like to be. */
const STAND: Partial<Record<HollowKind, [number, number]>> = { hexer: [9, 15], marksman: [7, 16] };

const STATS: Record<HollowKind, { hp: number; radius: number; height: number; speed: number; name: string }> = {
  wisp: { hp: 70, radius: 0.6, height: 1.2, speed: 6.5, name: 'Hollow Wisp' },
  sentinel: { hp: 170, radius: 0.6, height: 2.1, speed: 4.2, name: 'Hollow Sentinel' },
  brute: { hp: 650, radius: 1.4, height: 3.8, speed: 3, name: 'Hollow Brute' },
  nest: { hp: 1400, radius: 2.4, height: 7, speed: 0, name: 'Hollow Nest' },
  stalker: { hp: 95, radius: 0.6, height: 1.5, speed: 7.4, name: 'Hollow Stalker' },
  hexer: { hp: 130, radius: 0.5, height: 2.6, speed: 3.7, name: 'Hollow Hexer' },
  bulwark: { hp: 330, radius: 0.8, height: 2.6, speed: 3, name: 'Hollow Bulwark' },
  burster: { hp: 55, radius: 0.65, height: 1.7, speed: 6.1, name: 'Hollow Burster' },
  tyrant: { hp: 2200, radius: 1.6, height: 5.6, speed: 3.2, name: 'Hollow Tyrant' },
  cutthroat: { hp: 140, radius: 0.45, height: 1.8, speed: 4.9, name: 'Cutthroat' },
  marksman: { hp: 110, radius: 0.45, height: 1.8, speed: 4.3, name: 'Marksman' },
  captain: { hp: 620, radius: 0.6, height: 2.1, speed: 4.4, name: 'Outlaw Captain' },
};

export class Hollow extends Actor {
  readonly team = 'hollow' as const;
  name: string;
  radius: number;
  height: number;
  private speed: number;
  target: Actor | null = null;
  private retarget = 0;
  private atkCd = 1 + Math.random();
  private windup = 0;
  private t = Math.random() * 10;
  private parts: Parts = {};
  /** One of the newer Hollow, or an outlaw (bodies.ts). */
  private glass = false;
  private outlaw: OutlawBody | null = null;
  /** Just struck: 1 … 0. */
  private blow = 0;
  /** In the middle of a leap, and whom it has caught. */
  private leaping = false;
  /** Seconds left of slipping away round the side after a bite. */
  private skirt = 0;
  /** How often it has called for more of its kind, and seconds to the next shout. */
  private calls = 0;
  private shoutT = 6;
  private spawnT = 0;
  /** The pack this one hunts with (null: a loner, or a nest). */
  pack: Pack | null = null;
  /** Pulled back to heal: seconds left, and when it may do so again. */
  private retreatT = 0;
  private retreatCd = 20;
  private anchor: THREE.Vector3 | null = null;
  /** Seconds after death before removal. */
  gone = 0;

  constructor(ctx: Ctx, readonly kind: HollowKind, realm: Realm, pos: THREE.Vector3) {
    super(realm);
    const s = STATS[kind];
    this.name = s.name;
    this.radius = s.radius;
    this.height = s.height;
    this.speed = s.speed * (0.9 + Math.random() * 0.2);
    this.maxHp = this.hp = s.hp;
    this.pos.copy(pos);
    // Known at once: somebody may take aim at them before their first step.
    this.center.copy(pos).setY(pos.y + this.height * 0.5);
    this.build();
    this.attachHpBar(RED, s.height + 0.5);
    this.group.scale.setScalar(0.01);
    ctx.scene.add(this.group);
  }

  /** Which of the first Hollow this one's body is made like, when its own is missing. */
  private get like(): HollowKind {
    return this.kind === 'tyrant' || this.kind === 'captain' ? 'brute' : this.kind === 'wisp' || this.kind === 'nest' || this.kind === 'brute' ? this.kind : 'sentinel';
  }

  /** The body from the part library. Returns false (building nothing) without it. */
  private buildModelled(): boolean {
    const p = this.parts;
    const geo = (name: string) => model(`${this.like}_${name}`);
    const body = new THREE.Group();
    const core = (scale: number, x: number, y: number, z: number) => {
      const m = coreAt(scale, x, y, z);
      body.add(m);
      return m;
    };
    if (this.like === 'wisp') {
      const shell = geo('shell');
      if (!shell) return false;
      body.position.y = 1.8;
      core(1, 0, 0, 0);
      body.add((p['shell'] = edged(shell, shellMat)));
      for (let i = 0; i < 3; i++) body.add((p['s' + i] = shard()));
    } else if (this.like === 'nest') {
      const thorn = geo('thorn');
      const spire = geo('spire');
      if (!thorn || !spire) return false;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const m = edged(thorn, shellMat);
        m.scale.set(1.3, i % 2 ? 2.4 : 3.8, 1.3);
        m.position.set(Math.cos(a) * 2, 0, Math.sin(a) * 2);
        m.rotation.y = -a; // leaning in toward the heart
        body.add(m);
      }
      body.add(edged(spire, shellMat));
      p['heart'] = core(2.4, 0, 3.2, 0);
    } else {
      const [torso, arm, leg, eye] = ['body', 'arm', 'leg', 'eye'].map(geo);
      const head = geo('head');
      if (!torso || !arm || !leg || !eye) return false;
      const brute = this.like === 'brute';
      body.position.y = brute ? 2.3 : 1.2;
      body.add(edged(torso, shellMat));
      const look = new THREE.Mesh(eye, coreMat);
      body.add(look);
      if (brute) core(1.2, 0, 0.2, 0.95);
      else {
        core(0.5, 0, 0.15, 0.32);
        look.position.set(0, 0.98, 0.22);
        if (head) body.add(edged(head, shellMat).translateY(0.95));
      }
      for (const s of [-1, 1]) {
        const side = s < 0 ? 'L' : 'R';
        const a = (p['arm' + side] = edged(arm, shellMat));
        a.position.set((brute ? 1.55 : 0.55) * s, brute ? 0.4 : 0.5, 0);
        const l = (p['leg' + side] = edged(leg, shellMat));
        l.position.set((brute ? 0.6 : 0.2) * s, brute ? -0.9 : -0.4, 0);
        body.add(a, l);
      }
    }
    this.group.add(body);
    p['body'] = body;
    return true;
  }

  /** Great enough to be news. */
  get great(): boolean {
    return GREAT.has(this.kind);
  }

  get isOutlaw(): boolean {
    return OUTLAWS.has(this.kind);
  }

  private build(): void {
    if (this.isOutlaw && OutlawBody.ready()) {
      this.outlaw = new OutlawBody(this.kind as Outlaw, this.id, this.group);
      return;
    }
    const glass = glassBody(this.kind, this.group);
    if (glass) {
      this.parts = glass;
      this.glass = true;
      return;
    }
    if (this.buildModelled()) return;
    const g = this.group;
    const p = this.parts;
    if (this.like === 'wisp') {
      const body = new THREE.Group();
      body.position.y = 1.8;
      body.add(new THREE.Mesh(G.wispCore, coreMat));
      const shell = edged(G.wispShell, shellMat);
      shell.scale.set(1, 1.4, 1);
      body.add(shell);
      for (let i = 0; i < 3; i++) {
        const sh = shard();
        body.add(sh);
        p['s' + i] = sh;
      }
      g.add(body);
      p['body'] = body;
      p['shell'] = shell;
    } else if (this.like === 'nest') {
      // A jagged spire of black shards around a pulsing red heart.
      const body = new THREE.Group();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const sh = edged(G.sentBody, shellMat);
        const tall = i % 2 ? 2.2 : 3.4;
        sh.scale.set(1.4, tall, 1.4);
        sh.position.set(Math.cos(a) * 1.5, tall * 0.55, Math.sin(a) * 1.5);
        sh.rotation.set(Math.sin(a) * 0.35, a, Math.cos(a) * -0.35);
        body.add(sh);
      }
      const spire = edged(G.bruteBody, shellMat);
      spire.scale.set(0.9, 2.6, 0.9);
      spire.position.y = 3.4;
      body.add(spire);
      const heart = new THREE.Mesh(G.wispCore, coreMat);
      heart.scale.setScalar(2.4);
      heart.position.y = 3.2;
      body.add(heart);
      g.add(body);
      p['body'] = body;
      p['heart'] = heart;
    } else if (this.like === 'sentinel') {
      const body = new THREE.Group();
      body.position.y = 1.2;
      const torso = edged(G.sentBody, shellMat);
      torso.rotation.x = Math.PI;
      body.add(torso);
      const core = new THREE.Mesh(G.wispCore, coreMat);
      core.scale.setScalar(0.5);
      core.position.set(0, 0.15, 0.32);
      body.add(core);
      const head = edged(G.sentHead, shellMat);
      head.position.y = 0.95;
      head.scale.set(1, 1.3, 1);
      body.add(head);
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.05), coreMat);
      eye.position.set(0, 0.98, 0.2);
      body.add(eye);
      for (const s of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(0.55 * s, 0.5, 0);
        arm.add(edged(G.sentArm, shellMat));
        body.add(arm);
        p[s < 0 ? 'armL' : 'armR'] = arm;
        const leg = new THREE.Group();
        leg.position.set(0.2 * s, -0.4, 0);
        leg.add(edged(G.sentLeg, shellMat));
        body.add(leg);
        p[s < 0 ? 'legL' : 'legR'] = leg;
      }
      g.add(body);
      p['body'] = body;
    } else {
      const body = new THREE.Group();
      body.position.y = 2.3;
      const torso = edged(G.bruteBody, shellMat);
      torso.scale.set(1.25, 1, 1);
      body.add(torso);
      const core = new THREE.Mesh(G.wispCore, coreMat);
      core.scale.setScalar(1.2);
      core.position.set(0, 0.2, 0.95);
      body.add(core);
      for (const s of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(1.55 * s, 0.4, 0);
        arm.add(edged(G.bruteArm, shellMat));
        const fist = edged(G.bruteFist, shellMat);
        fist.position.y = -1.85;
        arm.add(fist);
        body.add(arm);
        p[s < 0 ? 'armL' : 'armR'] = arm;
        const leg = new THREE.Group();
        leg.position.set(0.6 * s, -0.9, 0);
        leg.add(edged(G.bruteLeg, shellMat));
        body.add(leg);
        p[s < 0 ? 'legL' : 'legR'] = leg;
      }
      g.add(body);
      p['body'] = body;
    }
  }

  update(ctx: Ctx, dt: number): void {
    this.t += dt;
    if (!this.alive) {
      this.gone += dt;
      this.outlaw?.sink(dt);
      return;
    }
    this.blow = Math.max(0, this.blow - dt * 3);
    this.spawnT = Math.min(1, this.spawnT + dt * 1.5);
    this.group.scale.setScalar(Math.max(0.01, 1 - Math.pow(1 - this.spawnT, 3)));
    const flies = this.kind === 'wisp';
    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    if (this.kind === 'nest') {
      // Rooted: nothing knocks, lifts or flings a nest.
      this.held = this.airborne = this.flung = false;
      this.vel.set(0, 0, 0);
      this.stun = 0;
      if (this.anchor) this.pos.copy(this.anchor);
      else this.anchor = this.pos.clone();
    }
    this.physics(ctx, dt, flies);
    if (!this.alive) return;
    if (this.leaping) this.land(ctx);
    if (flies && !this.airborne && !this.held) this.pos.y = this.realm.height(this.pos.x, this.pos.z);

    if (!this.held && this.stun <= 0 && !this.airborne && this.spawnT >= 1) this.think(ctx, dt);
    const moving = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ) / Math.max(dt, 1e-4);
    const seen = this.onScreen(ctx, 3);
    this.group.visible = seen;
    if (seen) this.animate(ctx, dt, moving);
    this.syncVisual(ctx.camera);
  }

  private pickTarget(ctx: Ctx): Actor | null {
    let best: Actor | null = null;
    let bs = Infinity;
    for (const a of ctx.sim.people) {
      if (!a.alive || a.hidden || a.realm !== this.realm) continue;
      const d = a.pos.distanceTo(this.pos);
      if (d > 90) continue;
      // Prey on the defenceless, but answer whoever hurts us.
      let s = d * (a.kind === 'citizen' ? 0.7 : 1);
      if (a === this.lastHurtBy && this.hurtT < 4) s *= 0.4;
      if (s < bs) {
        bs = s;
        best = a;
      }
    }
    // Summons and illusions draw attention (illusions irresistibly so).
    for (const m of ctx.sim.minions) {
      if (!m.alive || m.realm !== this.realm) continue;
      const s = m.pos.distanceTo(this.pos) * m.taunt;
      if (s < bs && s < 60) {
        bs = s;
        best = m;
      }
    }
    return best;
  }

  /** A nest: pulses at anyone who comes close; its pack does the rest. */
  private thinkNest(ctx: Ctx, dt: number): void {
    this.atkCd -= dt;
    if (this.atkCd > 0) return;
    this.atkCd = 3.5;
    const near = ctx.sim.hostilesNear(this, this.pos, 8);
    if (!near.length) return;
    ctx.fx.ring(this.pos, RED, 8, 0.6, 2.5);
    ctx.glow.emit({ pos: this.center, count: 30, speed: 8, color: RED, color2: 0x220008, size: 0.4, life: 0.5, intensity: 3 });
    for (const a of near) {
      _v.copy(a.pos).sub(this.pos).setY(0).normalize().multiplyScalar(9).setY(3);
      ctx.sim.hurt(a, 14, this, { color: '#ff5a6e', knock: _v.clone() });
    }
  }

  private think(ctx: Ctx, dt: number): void {
    if (this.kind === 'nest') {
      this.thinkNest(ctx, dt);
      return;
    }
    const order = this.pack?.order(this) ?? null;
    // Badly hurt and with packmates about: slip back to the leader and knit together.
    this.retreatCd -= dt;
    if (this.retreatT <= 0 && this.retreatCd <= 0 && !this.great && this.kind !== 'burster' && this.hp < this.maxHp * 0.25 && (this.pack?.members.length ?? 0) >= 2) {
      this.retreatT = 8;
      this.retreatCd = 35;
      ctx.sim.society.stats.retreats++;
    }
    const heal = this.retreatT > 0 || !!order?.heal;
    if (heal && this.hurtT > 2) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05 * dt);
    this.retarget -= dt;
    if (this.retarget <= 0 || !this.target || !this.target.alive || this.target.hidden || this.target.realm !== this.realm) {
      this.retarget = 0.6 + Math.random() * 0.4;
      this.target = this.pickTarget(ctx);
      // In a hunt the pack converges on one victim, unless someone is right here.
      const f = order?.focus;
      if (f && f.alive && !f.hidden && f.realm === this.realm && (!this.target || this.target.pos.distanceTo(this.pos) > 9)) this.target = f;
    }
    this.atkCd -= dt;
    if (this.retreatT > 0) {
      this.retreatT -= dt;
      const lead = this.pack?.leader();
      const to = lead && lead !== this ? lead.pos : this.pack?.home ?? this.realm.center;
      if (this.target && this.target.pos.distanceTo(this.pos) < 7) {
        // Back away from whoever is chasing.
        _v.copy(this.pos).sub(this.target.pos).setY(0).normalize().multiplyScalar(6).add(this.pos);
        this.moveToward(_v, this.speed * 1.1, dt, 6);
      } else this.moveToward(to, this.speed, dt, 5);
      this.clampInside();
      return;
    }
    // Holding a point (mustering, regrouping, draining, raising a nest): only nearby prey counts.
    if (order?.point) {
      const t = this.target;
      const close = t && Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) < order.leash;
      if (!close && this.windup <= 0) {
        if (Math.hypot(order.point.x - this.pos.x, order.point.z - this.pos.z) > 3) this.moveToward(order.point, this.speed * 0.8, dt, 4);
        this.clampInside();
        return;
      }
    }
    const t = this.target;
    if (!t) {
      // Drift toward the realm centre looking for prey.
      if (!this.realm.isWilds) this.moveToward(this.realm.center, this.speed * 0.4, dt, 3);
      return;
    }
    const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    if (this.windup > 0) {
      this.windup -= dt;
      this.faceToward(t.pos, dt, 6);
      if (this.windup <= 0) {
        this.blow = 1;
        this.strike(ctx, t, d);
      }
      return;
    }
    if (this.great) this.rally(ctx, dt);
    const pace = this.speed * (this.slow > 0 ? 0.5 : 1);
    switch (this.kind) {
      case 'stalker': {
        // In, bite, and out round the side again: it never stands to fight.
        this.skirt -= dt;
        if (this.skirt > 0) {
          const side = this.id % 2 ? 1 : -1;
          _v.set((this.pos.x - t.pos.x) / (d || 1), 0, (this.pos.z - t.pos.z) / (d || 1));
          _v.set(t.pos.x + (_v.x * 0.5 - _v.z * side) * 8, 0, t.pos.z + (_v.z * 0.5 + _v.x * side) * 8);
          this.moveToward(_v, pace, dt, 8);
        } else {
          if (d > 1.6) this.moveToward(t.pos, pace, dt, 8);
          if (this.atkCd <= 0 && d < 8.5) {
            this.atkCd = 2.2 + Math.random();
            this.windup = d > 3 ? 0.35 : 0.2;
          }
        }
        break;
      }
      case 'burster':
        if (d > 1.6) this.moveToward(t.pos, pace, dt, 7);
        if (d < 2.6) this.windup = 0.75;
        break;
      case 'hexer':
      case 'marksman': {
        const [near, far] = STAND[this.kind]!;
        if (d > far) this.moveToward(t.pos, pace, dt, 5);
        else if (d < near) {
          _v.copy(this.pos).sub(t.pos).setY(0).normalize().multiplyScalar(5).add(this.pos);
          this.moveToward(_v, pace * 0.9, dt, 7);
        } else this.faceToward(t.pos, dt, 6);
        if (d < far + 5 && this.atkCd <= 0) {
          this.atkCd = this.kind === 'hexer' ? 2.6 + Math.random() : 1.9 + Math.random() * 0.8;
          this.windup = 0.55;
        }
        break;
      }
      case 'bulwark':
        if (d > 2) this.moveToward(t.pos, pace, dt, 3.5);
        if (d < 2.9 && this.atkCd <= 0) {
          this.atkCd = 2 + Math.random() * 0.6;
          this.windup = 0.5;
        }
        break;
      case 'cutthroat':
      case 'captain':
        if (d > 1.7) this.moveToward(t.pos, pace, dt, 7);
        if (d < 2.6 && this.atkCd <= 0) {
          this.atkCd = 1.2 + Math.random() * 0.5;
          this.windup = this.kind === 'captain' ? 0.5 : 0.32;
        }
        break;
      case 'tyrant':
        if (d > 4) this.moveToward(t.pos, pace, dt, 3);
        if (d < 6 && this.atkCd <= 0) {
          this.atkCd = 2.8 + Math.random();
          this.windup = 1;
        }
        break;
      case 'wisp': {
        const want = 11;
        if (d > want + 2) this.moveToward(t.pos, this.speed, dt, 5);
        else {
          const side = Math.sin(this.t * 0.7 + this.id) > 0 ? 1 : -1;
          _v.set(-(t.pos.z - this.pos.z) * side, 0, (t.pos.x - this.pos.x) * side).normalize();
          this.pos.addScaledVector(_v, this.speed * 0.4 * dt);
          this.faceToward(t.pos, dt, 6);
        }
        if (d < 18 && this.atkCd <= 0) {
          this.atkCd = 1.6 + Math.random() * 0.8;
          this.windup = 0.35;
        }
        break;
      }
      case 'sentinel':
        if (d > 2.2) this.moveToward(t.pos, this.speed * (this.slow > 0 ? 0.5 : 1), dt, 6);
        if (d < 2.8 && this.atkCd <= 0) {
          this.atkCd = 1.3 + Math.random() * 0.5;
          this.windup = 0.4;
        } else if (d > 7 && d < 14 && this.atkCd <= -2) {
          this.atkCd = 3;
          this.windup = 0.6;
        }
        break;
      case 'brute':
        if (d > 3.4) this.moveToward(t.pos, this.speed * (this.slow > 0 ? 0.5 : 1), dt, 3);
        if (d < 4.5 && this.atkCd <= 0) {
          this.atkCd = 2.6 + Math.random();
          this.windup = 0.9;
        }
        break;
    }
    this.clampInside();
  }

  private clampInside(): void {
    const r = this.realm;
    const d = r.distToCenter(this.pos);
    if (d > r.walkRadius - 2) {
      const k = (r.walkRadius - 2) / d;
      this.pos.x = r.center.x + (this.pos.x - r.center.x) * k;
      this.pos.z = r.center.z + (this.pos.z - r.center.z) * k;
    }
  }

  /** Captains put heart into their men; a tyrant at bay calls more of its kind out of the ground. */
  private rally(ctx: Ctx, dt: number): void {
    this.shoutT -= dt;
    if (this.shoutT > 0 || !this.pack) return;
    if (this.kind === 'captain') {
      this.shoutT = 13;
      ctx.fx.ring(this.pos, 0xffb060, 9, 0.7, 2);
      for (const m of this.pack.members) if (m.pos.distanceToSquared(this.pos) < 200) m.shield = Math.max(m.shield, 28);
    } else if (this.kind === 'tyrant' && this.hp < this.maxHp * (0.66 - this.calls * 0.33)) {
      this.shoutT = 6;
      this.calls++;
      ctx.fx.ring(this.pos, RED, 14, 0.9, 3);
      ctx.sfx.play('dark', this.pos, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        _v.set(this.pos.x + Math.cos(a) * 5, 0, this.pos.z + Math.sin(a) * 5);
        _v.y = this.realm.height(_v.x, _v.z);
        ctx.sim.spawnHollow(i % 2 ? 'wisp' : 'stalker', this.realm, _v.clone(), this.pack);
      }
    }
  }

  /** How much of a blow gets through: a bulwark's shield takes most of what comes from in front. */
  ward(src: Actor): number {
    if (this.kind !== 'bulwark' || this.stun > 0 || this.airborne || this.held || !covered(this.yaw, src.pos.x - this.pos.x, src.pos.z - this.pos.z)) return 1;
    return 0.35;
  }

  /** Coming down on somebody at the end of a leap. */
  private land(ctx: Ctx): void {
    const t = this.target;
    if (t?.alive && !t.hidden && t.realm === this.realm && t.pos.distanceToSquared(this.pos) < 1.9 * 1.9) {
      this.leaping = false;
      _v.copy(this.vel).setY(0).normalize().multiplyScalar(4).setY(1.5);
      ctx.sim.hurt(t, 17, this, { color: '#ff5a6e', knock: _v.clone() });
      this.skirt = 1.6;
    } else if (!this.airborne) {
      this.leaping = false;
      this.skirt = 0.8;
    }
  }

  private burst(ctx: Ctx): void {
    const at = this.center.clone();
    ctx.fx.sphere(at, 0xff5a2a, 4.4, 0.4, 2.5);
    ctx.fx.ring(this.pos, RED, 5, 0.5, 2.5);
    ctx.glow.emit({ pos: at, count: 60, speed: 9, color: 0xff6a2a, color2: 0x220008, size: 0.5, life: 0.6, intensity: 3, gravity: 6 });
    if (this.pos.distanceTo(ctx.camera.position) < 70) {
      ctx.sfx.play('explosion', at, 0.7);
      ctx.shake = Math.max(ctx.shake, 0.25);
    }
    for (const a of ctx.sim.hostilesNear(this, at, 4.4)) {
      const k = Math.max(0.2, 1 - a.pos.distanceTo(this.pos) / 6);
      _v.copy(a.pos).sub(this.pos).setY(0).normalize().multiplyScalar(11 * k).setY(6 * k);
      ctx.sim.hurt(a, 12 + 26 * k, this, { color: '#ff8a4a', knock: _v.clone() });
    }
    ctx.sim.kill(this, null, true);
  }

  /** The newer Hollow, and the outlaws. False for the first four, who have their own ways. */
  private strikeNew(ctx: Ctx, t: Actor, d: number, near: boolean): boolean {
    const { sim } = ctx;
    const hit = (dmg: number, push: number, up = 1.2) => {
      _v.copy(t.pos).sub(this.pos).setY(0).normalize().multiplyScalar(push).setY(up);
      sim.hurt(t, dmg, this, { color: '#ff5a6e', knock: _v.clone() });
      if (near) ctx.sfx.play('hit', t.center, 0.5);
    };
    switch (this.kind) {
      case 'stalker':
        if (d < 2.6) {
          hit(13, 2);
          this.skirt = 1.4;
        } else if (d < 11) {
          // Off the ground and at their throat.
          _v.copy(t.pos).sub(this.pos).setY(0).normalize().multiplyScalar(Math.min(13, 4 + d * 1.1));
          this.vel.set(_v.x, 5.2, _v.z);
          this.airborne = this.leaping = true;
        }
        return true;
      case 'burster':
        this.burst(ctx);
        return true;
      case 'bulwark':
        if (d < 3.6) hit(20, 10, 2.6);
        return true;
      case 'cutthroat':
        if (d < 3) {
          hit(13, 2);
          // What they are here for.
          const p = t as Partial<Person>;
          if (t.team === 'people' && p.purse && this.pack) {
            const n = Math.min(p.purse, 2);
            p.purse -= n;
            this.pack.loot += n;
          }
        }
        return true;
      case 'captain':
        for (const a of sim.hostilesNear(this, this.pos, 3.2)) {
          if (Math.abs(this.bearing(a)) > 1.5) continue;
          _v.copy(a.pos).sub(this.pos).setY(0).normalize().multiplyScalar(7).setY(2);
          sim.hurt(a, 25, this, { color: '#ff5a6e', knock: _v.clone() });
        }
        if (near) ctx.sfx.play('hit', t.center, 0.6);
        return true;
      case 'marksman': {
        const from = this.pos.clone().setY(this.pos.y + 1.45);
        // Aimed a little ahead of somebody running, and a little above for the drop.
        const time = d / 34;
        const to = t.center.clone().sub(from).setY(t.center.y - from.y + 4.5 * time * time);
        const mesh = new THREE.Mesh(ARROW, arrowMat);
        if (near) ctx.sfx.play('hit', from, 0.2);
        ctx.projectiles.spawn({ pos: from, vel: to.multiplyScalar(1 / Math.max(0.05, time)), radius: 0.2, life: 1.6, gravity: 9, owner: this, pierce: 0, mesh, onHit: (_p, a) => sim.hurt(a, 14, this, { color: '#ffd0a0' }) });
        return true;
      }
      case 'hexer': {
        const from = this.pos.clone().setY(this.pos.y + 2.9);
        // Its own first: whoever is worst hurt near by is knit together again.
        const weak = this.pack?.members.filter((m) => m !== this && m.alive && m.hp < m.maxHp * 0.65 && m.pos.distanceToSquared(this.pos) < 18 * 18).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (weak && Math.random() < 0.6) {
          weak.hp = Math.min(weak.maxHp, weak.hp + Math.min(90, weak.maxHp * 0.25));
          ctx.fx.beam(from, weak.center, 0xff6a9a, 0.09, 0.45, 3);
          ctx.glow.emit({ pos: weak.center, count: 18, spread: weak.radius, speed: 1.4, vel: new THREE.Vector3(0, 2, 0), color: 0xff6a9a, size: 0.35, life: 0.8, intensity: 3 });
          return true;
        }
        const mesh = new THREE.Mesh(G.wispCore, HEX);
        if (near) ctx.sfx.play('dark', from, 0.25);
        ctx.projectiles.spawn({
          pos: from, vel: t.center.clone().sub(from).normalize().multiplyScalar(15), radius: 0.35, life: 2.6, gravity: 0, owner: this, pierce: 0, mesh, homing: 2.4, target: t,
          trail: (p) => ctx.glow.emit({ pos: p.pos, count: 1, speed: 0.3, color: 0xd04aff, color2: 0x220022, size: 0.45, life: 0.5, intensity: 3 }),
          onHit: (_p, a) => {
            sim.hurt(a, 13, this, { color: '#e07aff' });
            a.slow = Math.max(a.slow, 2.6);
          },
          onImpact: (_p, pt) => ctx.glow.emit({ pos: pt, count: 16, speed: 3, color: 0xd04aff, size: 0.35, life: 0.4, intensity: 3 }),
        });
        return true;
      }
      default: return false;
    }
  }

  /** The way to something, from straight ahead. */
  private bearing(a: Actor): number {
    return turn(this.yaw, Math.atan2(a.pos.x - this.pos.x, a.pos.z - this.pos.z));
  }

  private strike(ctx: Ctx, t: Actor, d: number): void {
    const near = this.pos.distanceTo(ctx.camera.position) < 70;
    if (this.strikeNew(ctx, t, d, near)) return;
    if (this.kind === 'wisp') {
      const from = this.center.clone();
      from.y = this.pos.y + 1.8;
      const dir = t.center.clone().sub(from).normalize();
      const mesh = new THREE.Mesh(G.bolt, glowMat(RED, 3));
      if (near) ctx.sfx.play('zap', from, 0.3);
      ctx.projectiles.spawn({
        pos: from, vel: dir.multiplyScalar(26), radius: 0.25, life: 1.5, gravity: 0, owner: this, pierce: 0, mesh, homing: 1.2, target: t,
        trail: (p) => ctx.glow.emit({ pos: p.pos, count: 1, speed: 0.2, color: RED, color2: 0x220008, size: 0.35, life: 0.35, intensity: 3 }),
        onHit: (_p, a) => ctx.sim.hurt(a, 9, this, { color: '#ff5a6e' }),
        onImpact: (_p, pt) => ctx.glow.emit({ pos: pt, count: 10, speed: 3, color: RED, size: 0.3, life: 0.3, intensity: 3 }),
      });
      return;
    }
    if (this.kind === 'sentinel') {
      if (d > 4) {
        // Glitch beam.
        const from = this.center.clone().setY(this.pos.y + 2.2);
        ctx.fx.beam(from, t.center, RED, 0.06, 0.25, 3);
        ctx.sim.hurt(t, 12, this, { color: '#ff5a6e' });
        if (near) ctx.sfx.play('laser', from, 0.4);
        return;
      }
      if (d < 3.2) {
        _v.copy(t.pos).sub(this.pos).setY(0).normalize().multiplyScalar(5).setY(1.5);
        ctx.sim.hurt(t, 14, this, { color: '#ff5a6e', knock: _v.clone() });
        if (near) ctx.sfx.play('hit', t.center, 0.5);
      }
      return;
    }
    // The slam of a brute, or of a tyrant.
    const tyrant = this.kind === 'tyrant';
    const wide = tyrant ? 8 : 5.5;
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const at = this.pos.clone().addScaledVector(fwd, tyrant ? 3.4 : 2.4);
    at.y = this.realm.height(at.x, at.z);
    ctx.fx.ring(at, RED, wide + 0.5, 0.5, 2.5);
    ctx.smoke.emit({ pos: at, count: 14, speed: 5, spread: 1, color: 0x2a2228, size: 1.4, sizeEnd: 3, life: 1, drag: 3 });
    ctx.glow.emit({ pos: at, count: 30, speed: 7, color: RED, color2: 0x220008, size: 0.4, life: 0.5, intensity: 3, gravity: 10 });
    if (near) {
      ctx.sfx.play('explosion', at, 0.7);
      ctx.shake = Math.max(ctx.shake, 0.3);
    }
    for (const a of ctx.sim.hostilesNear(this, at, wide)) {
      const k = 1 - a.pos.distanceTo(at) / (wide + 1.5);
      _v.copy(a.pos).sub(at).setY(0).normalize().multiplyScalar(14 * k).setY(6 * k);
      ctx.sim.hurt(a, (22 + 18 * k) * (tyrant ? 1.35 : 1), this, { color: '#ff5a6e', knock: _v.clone() });
    }
    ctx.sim.ping(at, 3, this);
  }

  private animate(ctx: Ctx, dt: number, speed: number): void {
    const p = this.parts;
    const t = this.t;
    const w = this.windup;
    if (this.glass || this.outlaw) {
      const pose = { t, dt, speed, stride: Math.min(1, speed / this.speed), windup: w > 0, blow: this.blow, guard: this.hurtT < 3 || !!this.target, fuse: this.kind === 'burster' && w > 0 ? 1 - w / 0.75 : 0 };
      if (this.outlaw) this.outlaw.pose(pose);
      else poseGlass(this.kind, p, pose);
      if (this.kind === 'hexer' && Math.random() < dt * 6) ctx.glow.emit({ pos: this.center, count: 1, spread: 0.5, speed: 0.2, vel: SINK, color: 0xd04aff, color2: 0x220022, size: 0.35, life: 1, intensity: 2 });
      return;
    }
    if (this.kind === 'nest') {
      const beat = 1 + Math.pow(Math.max(0, Math.sin(t * 2.2)), 8) * 0.35;
      p['heart'].scale.setScalar(2.4 * beat);
      p['body'].rotation.y = t * 0.05;
      return;
    }
    if (this.kind === 'wisp') {
      const b = p['body'];
      b.position.y = 1.8 + Math.sin(t * 2.5) * 0.25;
      p['shell'].rotation.y = t * 1.5;
      p['shell'].scale.setScalar(1 + (w > 0 ? 0.3 : 0));
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + (i / 3) * Math.PI * 2;
        p['s' + i].position.set(Math.cos(a) * 0.9, Math.sin(a * 2) * 0.2, Math.sin(a) * 0.9);
        p['s' + i].rotation.set(t * 4, t * 3, 0);
      }
      return;
    }
    const stride = Math.min(1, speed / this.speed);
    const s = Math.sin(t * (this.like === 'brute' ? 4 : 8)) * stride;
    p['legL'].rotation.x = s * 0.7;
    p['legR'].rotation.x = -s * 0.7;
    const raise = w > 0 ? (this.like === 'brute' ? -2.6 : -1.8) : 0;
    p['armL'].rotation.x = THREE.MathUtils.lerp(p['armL'].rotation.x, raise || -s * 0.5, Math.min(1, dt * 12));
    p['armR'].rotation.x = THREE.MathUtils.lerp(p['armR'].rotation.x, raise || s * 0.5, Math.min(1, dt * 12));
    p['body'].rotation.z = Math.sin(t * 13) * 0.02 + (Math.random() < 0.01 ? (Math.random() - 0.5) * 0.3 : 0);
  }

  die(ctx: Ctx): void {
    this.alive = false;
    this.held = false;
    if (this.outlaw) {
      // People, whatever else they are: they fall down, and lie there.
      this.outlaw.fall();
      ctx.smoke.emit({ pos: this.pos, count: 6, speed: 1.4, spread: 0.6, color: 0x8a7e70, size: 0.5, sizeEnd: 1.4, life: 0.8, drag: 3 });
      return;
    }
    this.group.visible = false;
    const near = this.pos.distanceTo(ctx.camera.position) < 80;
    const big = this.great;
    const n = this.kind === 'nest' || this.kind === 'tyrant' ? 24 : big ? 14 : 7;
    const debris = new THREE.Group();
    const pieces: { m: THREE.Mesh; v: THREE.Vector3; r: THREE.Vector3 }[] = [];
    for (let i = 0; i < n; i++) {
      const m = shard();
      m.scale.setScalar(big ? 2.2 : 1.2);
      m.position.copy(this.center).add(new THREE.Vector3((Math.random() - 0.5) * this.radius, (Math.random() - 0.5) * this.height * 0.6, (Math.random() - 0.5) * this.radius));
      const v = new THREE.Vector3((Math.random() - 0.5) * 9, 4 + Math.random() * 6, (Math.random() - 0.5) * 9);
      pieces.push({ m, v, r: new THREE.Vector3(Math.random() * 8, Math.random() * 8, 0) });
      debris.add(m);
    }
    const realm = this.realm;
    ctx.fx.add(debris, 1.6, (k, dt) => {
      for (const pc of pieces) {
        pc.v.y -= 20 * dt;
        pc.m.position.addScaledVector(pc.v, dt);
        const g = realm.height(pc.m.position.x, pc.m.position.z);
        if (pc.m.position.y < g) {
          pc.m.position.y = g;
          pc.v.multiplyScalar(0.4);
          pc.v.y = Math.abs(pc.v.y) * 0.3;
        }
        pc.m.rotation.x += pc.r.x * dt;
        pc.m.rotation.y += pc.r.y * dt;
        pc.m.scale.multiplyScalar(k > 0.7 ? 0.93 : 1);
      }
    });
    ctx.glow.emit({ pos: this.center, count: big ? 90 : 40, speed: 6, spread: this.radius * 0.5, color: RED, color2: 0x1a0006, size: 0.45, life: 0.8, intensity: 3, drag: 2 });
    ctx.fx.sphere(this.center, RED, this.radius * 1.8, 0.3, 2);
    if (near) ctx.sfx.play(big ? 'bigboom' : 'explosion', this.center, big ? 0.8 : 0.5);
  }

  /** Slip out of the world unseen, as nobody is near. */
  vanish(): void {
    this.alive = false;
    this.group.visible = false;
    this.gone = 99;
  }

  dispose(ctx: Ctx): void {
    this.outlaw?.dispose();
    ctx.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.geometry.userData['shared']) m.geometry.dispose();
    });
  }
}

const _v = new THREE.Vector3();
/** What drifts down off a hexer's robes. */
const SINK = new THREE.Vector3(0, -0.7, 0);
const HEX = glowMat(0xd04aff, 3);
const ARROW = new THREE.CylinderGeometry(0.016, 0.022, 0.8, 5).rotateX(Math.PI / 2);
const arrowMat = new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8 });
for (const o of [HEX, ARROW, arrowMat]) o.userData['shared'] = true;
