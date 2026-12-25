import * as THREE from 'three';
import type { Ctx } from '../ctx';
import { Actor } from '../actor';
import type { Realm } from '../land/realm';
import { glowMat } from '../drawing/effects';
import { model } from '../drawing/models';
import type { Pack } from './packs';

export type HollowKind = 'wisp' | 'sentinel' | 'brute' | 'nest';

const RED = 0xff2a4a;
const shellMat = new THREE.MeshStandardMaterial({ color: 0x0b0b12, metalness: 0.6, roughness: 0.35, flatShading: true });
const coreMat = new THREE.MeshStandardMaterial({ color: 0x110006, emissive: RED, emissiveIntensity: 3.2 });
const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(RED).multiplyScalar(2.2) });
for (const m of [shellMat, coreMat, edgeMat]) m.userData['shared'] = true;

const share = <T extends THREE.BufferGeometry>(g: T): T => {
  g.userData['shared'] = true;
  return g;
};
const G = {
  wispCore: share(new THREE.IcosahedronGeometry(0.32, 0)),
  wispShell: share(new THREE.OctahedronGeometry(0.6, 0)),
  sentBody: share(new THREE.CylinderGeometry(0.35, 0.5, 1.2, 5)),
  sentHead: share(new THREE.OctahedronGeometry(0.32, 0)),
  sentArm: share(new THREE.BoxGeometry(0.16, 0.9, 0.16).translate(0, -0.4, 0)),
  sentLeg: share(new THREE.CylinderGeometry(0.1, 0.06, 0.9, 4).translate(0, -0.45, 0)),
  bruteBody: share(new THREE.DodecahedronGeometry(1.2, 0)),
  bruteArm: share(new THREE.BoxGeometry(0.55, 1.8, 0.55).translate(0, -0.8, 0)),
  bruteFist: share(new THREE.DodecahedronGeometry(0.5, 0)),
  bruteLeg: share(new THREE.BoxGeometry(0.5, 1.2, 0.5).translate(0, -0.6, 0)),
  shard: share(new THREE.TetrahedronGeometry(0.25, 0)),
  bolt: share(new THREE.SphereGeometry(0.2, 8, 6)),
};
const edges = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
function edged(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  let e = edges.get(geo);
  if (!e) {
    // Modelled shapes have more facets: only their sharper creases glow.
    e = share(new THREE.EdgesGeometry(geo, Object.values(G).includes(geo as never) ? 1 : 32));
    edges.set(geo, e);
  }
  m.add(new THREE.LineSegments(e, edgeMat));
  return m;
}

/** A splinter of Hollow glass. */
const shard = () => edged(model('hollow_shard') ?? G.shard, shellMat);

const STATS: Record<HollowKind, { hp: number; radius: number; height: number; speed: number; name: string }> = {
  wisp: { hp: 70, radius: 0.6, height: 1.2, speed: 6.5, name: 'Hollow Wisp' },
  sentinel: { hp: 170, radius: 0.6, height: 2.1, speed: 4.2, name: 'Hollow Sentinel' },
  brute: { hp: 650, radius: 1.4, height: 3.8, speed: 3, name: 'Hollow Brute' },
  nest: { hp: 1400, radius: 2.4, height: 7, speed: 0, name: 'Hollow Nest' },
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
  private parts: Record<string, THREE.Object3D> = {};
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
    this.build();
    this.attachHpBar(RED, s.height + 0.5);
    this.group.scale.setScalar(0.01);
    ctx.scene.add(this.group);
  }

  /** The body from the part library. Returns false (building nothing) without it. */
  private buildModelled(): boolean {
    const p = this.parts;
    const geo = (name: string) => model(`${this.kind}_${name}`);
    const body = new THREE.Group();
    const core = (scale: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(G.wispCore, coreMat);
      m.scale.setScalar(scale);
      m.position.set(x, y, z);
      body.add(m);
      return m;
    };
    if (this.kind === 'wisp') {
      const shell = geo('shell');
      if (!shell) return false;
      body.position.y = 1.8;
      core(1, 0, 0, 0);
      body.add((p['shell'] = edged(shell, shellMat)));
      for (let i = 0; i < 3; i++) body.add((p['s' + i] = shard()));
    } else if (this.kind === 'nest') {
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
      const brute = this.kind === 'brute';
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

  private build(): void {
    if (this.buildModelled()) return;
    const g = this.group;
    const p = this.parts;
    if (this.kind === 'wisp') {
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
    } else if (this.kind === 'nest') {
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
    } else if (this.kind === 'sentinel') {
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
      return;
    }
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
    if (flies && !this.airborne && !this.held) this.pos.y = this.realm.height(this.pos.x, this.pos.z);

    if (!this.held && this.stun <= 0 && !this.airborne && this.spawnT >= 1) this.think(ctx, dt);
    const moving = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ) / Math.max(dt, 1e-4);
    const seen = this.onScreen(ctx, 3);
    this.group.visible = seen;
    if (seen) this.animate(dt, moving);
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
    if (this.retreatT <= 0 && this.retreatCd <= 0 && this.kind !== 'brute' && this.hp < this.maxHp * 0.25 && (this.pack?.members.length ?? 0) >= 2) {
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
      this.moveToward(this.realm.center, this.speed * 0.4, dt, 3);
      return;
    }
    const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    if (this.windup > 0) {
      this.windup -= dt;
      this.faceToward(t.pos, dt, 6);
      if (this.windup <= 0) this.strike(ctx, t, d);
      return;
    }
    switch (this.kind) {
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

  private strike(ctx: Ctx, t: Actor, d: number): void {
    const near = this.pos.distanceTo(ctx.camera.position) < 70;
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
    // Brute slam.
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const at = this.pos.clone().addScaledVector(fwd, 2.4);
    at.y = this.realm.height(at.x, at.z);
    ctx.fx.ring(at, RED, 6, 0.5, 2.5);
    ctx.smoke.emit({ pos: at, count: 14, speed: 5, spread: 1, color: 0x2a2228, size: 1.4, sizeEnd: 3, life: 1, drag: 3 });
    ctx.glow.emit({ pos: at, count: 30, speed: 7, color: RED, color2: 0x220008, size: 0.4, life: 0.5, intensity: 3, gravity: 10 });
    if (near) {
      ctx.sfx.play('explosion', at, 0.7);
      ctx.shake = Math.max(ctx.shake, 0.3);
    }
    for (const a of ctx.sim.hostilesNear(this, at, 5.5)) {
      const k = 1 - a.pos.distanceTo(at) / 7;
      _v.copy(a.pos).sub(at).setY(0).normalize().multiplyScalar(14 * k).setY(6 * k);
      ctx.sim.hurt(a, 22 + 18 * k, this, { color: '#ff5a6e', knock: _v.clone() });
    }
    ctx.sim.ping(at, 3, this);
  }

  private animate(dt: number, speed: number): void {
    const p = this.parts;
    const t = this.t;
    const w = this.windup;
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
    const s = Math.sin(t * (this.kind === 'brute' ? 4 : 8)) * stride;
    p['legL'].rotation.x = s * 0.7;
    p['legR'].rotation.x = -s * 0.7;
    const raise = w > 0 ? (this.kind === 'brute' ? -2.6 : -1.8) : 0;
    p['armL'].rotation.x = THREE.MathUtils.lerp(p['armL'].rotation.x, raise || -s * 0.5, Math.min(1, dt * 12));
    p['armR'].rotation.x = THREE.MathUtils.lerp(p['armR'].rotation.x, raise || s * 0.5, Math.min(1, dt * 12));
    p['body'].rotation.z = Math.sin(t * 13) * 0.02 + (Math.random() < 0.01 ? (Math.random() - 0.5) * 0.3 : 0);
  }

  die(ctx: Ctx): void {
    this.alive = false;
    this.group.visible = false;
    this.held = false;
    const near = this.pos.distanceTo(ctx.camera.position) < 80;
    const big = this.kind === 'brute' || this.kind === 'nest';
    const n = this.kind === 'nest' ? 24 : big ? 14 : 7;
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

  dispose(ctx: Ctx): void {
    ctx.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.geometry.userData['shared']) m.geometry.dispose();
    });
  }
}

const _v = new THREE.Vector3();
