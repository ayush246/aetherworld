/** The camera: finds what is worth watching and films it, or goes where the observer takes it. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Ctx } from './ctx';
import type { Actor } from './actor';
import type { Realm } from './land/realm';
import { Person } from './people/people';
import type { Vista } from './land/landscape';
import { SEA_LEVEL } from './land/place';
import type { Hotspot } from './sim';
import { pick } from './maths';

type ShotKind = 'establish' | 'universe' | 'action' | 'chase' | 'portrait' | 'street' | 'vista';
export type CamMode = 'director' | 'free' | 'follow';

interface Shot {
  kind: ShotKind;
  t: number;
  dur: number;
  realm: Realm | null;
  actor: Actor | null;
  spot: Hotspot | null;
  vista?: Vista;
  /** Interest of this shot when chosen, for interrupt decisions. */
  score: number;
  angle: number;
  dist: number;
  height: number;
  spin: number;
  caption: string;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export class Director {
  mode: CamMode = 'director';
  caption = '';
  followed: Person | null = null;
  readonly controls: OrbitControls;
  private shot: Shot | null = null;
  private readonly look = new THREE.Vector3();
  private readonly wantPos = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  // Fly transition.
  private fly = 1;
  private flyDur = 1;
  private readonly flyFromPos = new THREE.Vector3();
  private readonly flyFromLook = new THREE.Vector3();
  private flyArc = 0;
  private lastKinds: ShotKind[] = [];
  private readonly prevTarget = new THREE.Vector3();
  private down: { x: number; y: number; moved: boolean } | null = null;
  private freeFly: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  /** Something moving that the free camera keeps pace with until it is flown elsewhere. */
  private escort: { pos: THREE.Vector3; last: THREE.Vector3 } | null = null;
  private readonly ray = new THREE.Raycaster();
  private occLift = 0;
  private occT = 0;
  /** What the current look along the line of sight has still to check. */
  private occLeft: THREE.Mesh[] = [];
  // Free fly-camera.
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private readonly freeVel = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _want = new THREE.Vector3();

  constructor(
    private readonly ctx: Ctx,
    private readonly dom: HTMLElement,
  ) {
    const cam = ctx.camera;
    this.controls = new OrbitControls(cam, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 1600;
    this.controls.minDistance = 3;
    this.controls.enabled = false;
    cam.position.set(900, 420, 900);
    this.look.set(0, 0, 0);
    cam.lookAt(this.look);
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContext);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    this.controls.dispose();
    this.dom.removeEventListener('pointerdown', this.onDown);
    this.dom.removeEventListener('pointermove', this.onMove);
    this.dom.removeEventListener('pointerup', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('contextmenu', this.onContext);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    if (this.mouseLocked) document.exitPointerLock();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  // ---------------------------------------------------------------- input

  private static readonly MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);

  /** Something lies over the world and has the keyboard to itself. */
  deaf = false;

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (this.deaf || !Director.MOVE_KEYS.has(e.code)) return;
    this.keys.add(e.code);
    // Any movement key takes the camera out of director / follow and captures the mouse.
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.repeat) return;
    if (this.mode !== 'free') this.setMode('free', true);
    else if (!this.mouseLocked && !this.lockPendingAt && !this.lockFailed) this.lockMouse();
  };

  /** A scripted fly-to (realm jump / follow) is in progress; user input waits for it. */
  private get flying(): boolean {
    return !!this.freeFly && this.fly < 1;
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.down = null;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.mode !== 'free' || this.flying) return;
    e.preventDefault();
    this.ctx.camera.getWorldDirection(this._fwd);
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 5 : 1;
    this.ctx.camera.position.addScaledVector(this._fwd, -Math.sign(e.deltaY) * 15 * fast);
  };

  /** True while the mouse is captured for free-camera mouse look. */
  get mouseLocked(): boolean {
    return document.pointerLockElement === this.dom;
  }

  /** Time the pointer lock was last released (Esc releases it; don't treat that Esc as "director"). */
  unlockedAt = -1e9;

  /** Pointer lock is unavailable here (e.g. an embedded preview); plain mouse movement looks instead. */
  private lockFailed = false;

  private onLockChange = () => {
    if (!this.mouseLocked) {
      this.unlockedAt = performance.now();
      this.down = null;
    } else {
      this.lockFailed = false;
      this.lockPendingAt = 0;
    }
    if (this.mode === 'free') this.caption = this.freeCaption();
  };

  private onLockError = () => {
    this.lockPendingAt = 0;
    this.lockFailed = true;
    if (this.mode === 'free') this.caption = this.freeCaption();
  };

  private freeCaption(): string {
    if (this.mouseLocked) return 'Mouse look · move the mouse to turn, WASD to fly, click to follow the person at the centre, Esc to release';
    if (this.lockFailed) return 'Free camera · move the mouse to look, WASD to fly, Q / E down / up, Shift for speed';
    return 'Free camera · click to capture the mouse (or drag to look), WASD to fly, Q / E down / up, Shift for speed';
  }

  private onContext = (e: Event) => e.preventDefault();

  /** What a click does while the observer has a tool in hand (world.ts). */
  onTool: ((x: number, y: number) => void) | null = null;

  private onDown = (e: PointerEvent) => {
    if (this.mouseLocked) {
      if (this.onTool && e.button === 0) {
        const box = this.dom.getBoundingClientRect();
        this.onTool(box.left + box.width / 2, box.top + box.height / 2);
        return;
      }
      // Click while looking: follow whoever is under the centre dot.
      if (e.button === 0) {
        const rect = this.dom.getBoundingClientRect();
        const p = this.pickPerson(rect.left + rect.width / 2, rect.top + rect.height / 2, 30);
        if (p) this.follow(p);
      }
      return;
    }
    this.down = { x: e.clientX, y: e.clientY, moved: false };
    this.dom.setPointerCapture?.(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (this.mode === 'free' && !this.flying) {
      // Captured mouse, or no lock available: plain movement turns the camera.
      if (this.mouseLocked) {
        this.turn(e.movementX, e.movementY, 0.0022);
        return;
      }
      if (this.lockFailed && !this.down) {
        this.turn(e.movementX, e.movementY, 0.003);
        return;
      }
    }
    if (!this.down) return;
    if (!this.down.moved && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) {
      this.down.moved = true;
      if (this.mode === 'director') this.setMode('free');
    }
    // Drag (any button) to look in free mode.
    if (this.down.moved && this.mode === 'free' && !this.flying) this.turn(e.movementX, e.movementY, 0.003);
  };

  private turn(dx: number, dy: number, sens: number): void {
    // Guard against the occasional huge jump some browsers report on lock.
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.5, 1.5);
  }

  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || d.moved || e.button !== 0) return;
    if (this.onTool) {
      this.onTool(e.clientX, e.clientY);
      return;
    }
    // In free mode only a click right on someone follows them; anything else captures the mouse.
    const p = this.pickPerson(e.clientX, e.clientY, this.mode === 'free' ? 16 : 40);
    if (p) this.follow(p);
    else if (this.mode === 'free') this.lockMouse();
  };

  private lockPendingAt = 0;

  lockMouse(): void {
    if (this.mouseLocked) return;
    this.lockPendingAt = performance.now();
    try {
      const r = this.dom.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch((err: unknown) => {
        console.warn('Pointer lock refused; falling back to plain mouse look.', err);
        this.onLockError();
      });
    } catch (err) {
      console.warn('Pointer lock unavailable; falling back to plain mouse look.', err);
      this.onLockError();
    }
  }

  private pickPerson(cx: number, cy: number, maxPx = 40): Person | null {
    const rect = this.dom.getBoundingClientRect();
    const v = new THREE.Vector3();
    let best: Person | null = null;
    let bd = maxPx;
    const cam = this.ctx.camera;
    for (const p of this.ctx.sim.people) {
      if (!p.alive || p.hidden) continue;
      v.copy(p.center).project(cam);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * rect.width + rect.left;
      const sy = (-v.y * 0.5 + 0.5) * rect.height + rect.top;
      const dist = p.center.distanceTo(cam.position);
      const r = Math.max(14, 40 * (25 / Math.max(dist, 1)));
      const d = Math.hypot(sx - cx, sy - cy);
      if (d < Math.min(bd, r + 10)) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- modes

  setMode(m: CamMode, lock = false): void {
    this.mode = m;
    this.freeFly = null;
    this.escort = null;
    // Cancel any director transition so user control starts immediately.
    this.fly = 1;
    if (m !== 'free' && this.mouseLocked) document.exitPointerLock();
    if (m === 'free' && lock) this.lockMouse();
    if (m === 'director') {
      this.controls.enabled = false;
      this.followed = null;
      this.shot = null;
    } else if (m === 'free') {
      this.controls.enabled = false;
      this.followed = null;
      this.freeVel.set(0, 0, 0);
      this.syncAngles();
      this.caption = this.freeCaption();
    } else {
      this.controls.enabled = true;
      this.controls.target.copy(this.look);
    }
  }

  /** Take yaw / pitch from wherever the camera currently points. */
  private syncAngles(): void {
    const e = new THREE.Euler().setFromQuaternion(this.ctx.camera.quaternion, 'YXZ');
    this.yaw = e.y;
    this.pitch = THREE.MathUtils.clamp(e.x, -1.5, 1.5);
  }

  follow(p: Person): void {
    this.followed = p;
    this.setMode('follow');
    this.followed = p;
    const cam = this.ctx.camera;
    const dir = cam.position.clone().sub(p.center);
    const want = Math.min(dir.length(), 14);
    this.freeFly = {
      look: p.center.clone(),
      pos: p.center.clone().add(dir.setLength(want).setY(Math.max(3, dir.y > 0 ? Math.min(dir.y, 7) : 4))),
    };
    this.beginFly();
    this.prevTarget.copy(p.center);
  }

  /**
   * Switch to the previous / next person on the same realm as the one being followed
   * (or the realm the camera is over). Stable order, so stepping back returns to them.
   */
  followStep(dir: 1 | -1): void {
    const cur = this.followed;
    const realm = cur?.realm ?? this.ctx.sim.realmAt(this.ctx.camera.position) ?? this.ctx.sim.nexus;
    const pool = this.ctx.sim.people.filter((p) => p.realm === realm && p.alive && !p.hidden && p.state !== 'transit');
    if (!pool.length) return;
    pool.sort((a, b) => a.id - b.id);
    let i = cur ? pool.indexOf(cur) : -1;
    if (i < 0) {
      // Not following anyone here: start from whoever is nearest the camera.
      const cam = this.ctx.camera.position;
      i = pool.reduce((best, p, k) => (p.center.distanceToSquared(cam) < pool[best].center.distanceToSquared(cam) ? k : best), 0);
      this.follow(pool[i]);
      return;
    }
    this.follow(pool[(i + dir + pool.length) % pool.length]);
  }

  /** Follow a person by id (from the people list). */
  followId(id: number): boolean {
    const p = this.ctx.sim.people.find((q) => q.id === id);
    if (!p?.alive) return false;
    this.follow(p);
    return true;
  }

  followNext(): void {
    const ws = this.ctx.sim.people.filter((p) => p.isWielder && p.alive);
    const fighting = ws.filter((p) => p.state === 'fight' || p.state === 'spar');
    const pool = fighting.length ? fighting : ws;
    if (!pool.length) return;
    const i = this.followed ? pool.indexOf(this.followed) : -1;
    this.follow(pool[(i + 1) % pool.length]);
  }

  focusRealm(r: Realm): void {
    this.setMode('free');
    const ang = Math.atan2(r.center.z, r.center.x) + 0.6;
    // Under the sea one can't see as far, and under the ground there are walls.
    const [out, up] = r.def.place === 'cave' ? [0.74, 27] : r.def.place === 'sea' ? [0.95, 42] : [1.25, r.radius * 0.6];
    this.freeFly = {
      look: r.center.clone().setY(r.center.y + 4),
      pos: r.center.clone().add(new THREE.Vector3(Math.cos(ang) * r.radius * out, up, Math.sin(ang) * r.radius * out)),
    };
    this.caption = `${r.def.name} · ${r.def.subtitle}`;
    this.beginFly();
  }

  private vistaAt = -1;

  /** Fly to the next city, lake or mountain range. */
  nextVista(): void {
    const list = this.ctx.landscape?.vistas ?? [];
    if (!list.length) return;
    const v = list[(this.vistaAt = (this.vistaAt + 1) % list.length)];
    this.behold(v.look, v.dist, v.height, v.name);
  }

  /**
   * Fly to within sight of a point. `moving`: a position that goes on changing (a ship's), which
   * the camera then keeps pace with.
   */
  behold(look: THREE.Vector3, dist: number, height: number, caption: string, moving?: THREE.Vector3): void {
    this.setMode('free');
    const a = Math.atan2(this.ctx.camera.position.z - look.z, this.ctx.camera.position.x - look.x);
    const pos = new THREE.Vector3(look.x + Math.cos(a) * dist, 0, look.z + Math.sin(a) * dist);
    pos.y = Math.max(look.y + height, this.ctx.sim.heightAt(pos.x, pos.z, look.y) + Math.min(14, height));
    this.freeFly = { look: look.clone(), pos };
    if (moving) this.escort = { pos: moving, last: moving.clone() };
    this.caption = caption;
    this.beginFly();
  }

  /** Fly down to look at something somebody made, from its front if nothing is in the way. */
  visit(realm: Realm, at: THREE.Vector3, yaw: number, caption: string): void {
    this.setMode('free');
    let a = yaw;
    for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1]) {
      a = yaw + off;
      if (!realm.obstacles.blocked(at.x + Math.sin(a) * 6.5, at.z + Math.cos(a) * 6.5, 1) && !realm.obstacles.blocked(at.x + Math.sin(a) * 4, at.z + Math.cos(a) * 4, 0.6)) break;
    }
    const pos = new THREE.Vector3(at.x + Math.sin(a) * 6.5, 0, at.z + Math.cos(a) * 6.5);
    pos.y = Math.max(realm.height(pos.x, pos.z) + 1.6, at.y + 2.6);
    this.freeFly = { look: at.clone().setY(at.y + 1.4), pos };
    this.caption = caption;
    this.beginFly();
  }

  private beginFly(): void {
    const cam = this.ctx.camera;
    this.flyFromPos.copy(cam.position);
    this.flyFromLook.copy(this.look);
    const target = this.freeFly ? this.freeFly.pos : this.wantPos;
    const dist = this.flyFromPos.distanceTo(target);
    this.flyDur = THREE.MathUtils.clamp(dist / 320, 1.1, 5.5);
    this.flyArc = dist > 150 ? Math.min(dist * 0.2, 320) : 0;
    // The director cuts between far places rather than racing across the world.
    this.fly = this.mode === 'director' && dist > 1100 ? 1 : 0;
    const { sim } = this.ctx;
    const [from, to] = [sim.cavernAt(this.flyFromPos), sim.cavernAt(target)];
    if (from !== to) {
      // There is rock between: nobody flies through that.
      this.flyFromPos.copy(target);
      this.flyFromLook.copy(this.freeFly ? this.freeFly.look : this.wantLook);
      this.flyDur = 0.01;
      this.flyArc = 0;
      if (!this.freeFly) this.fly = 1;
    } else if (to || target.y < SEA_LEVEL) this.flyArc = Math.min(this.flyArc, 12);
    if (this.fly) {
      cam.position.copy(target);
      this.look.copy(this.freeFly ? this.freeFly.look : this.wantLook);
    }
  }

  // ---------------------------------------------------------------- director logic

  private hottest(): Hotspot | null {
    let best: Hotspot | null = null;
    for (const h of this.ctx.sim.hotspots) if (!best || h.weight > best.weight) best = h;
    return best;
  }

  private chooseShot(): Shot {
    const sim = this.ctx.sim;
    const hot = this.hottest();
    const base = (kind: ShotKind, dur: number): Shot => ({
      kind, t: 0, dur, realm: null, actor: null, spot: null, score: 0,
      angle: Math.random() * Math.PI * 2, dist: 18, height: 7, spin: (Math.random() < 0.5 ? -1 : 1) * (0.08 + Math.random() * 0.1), caption: '',
    });
    const recent = (k: ShotKind) => this.lastKinds.slice(-2).includes(k);

    if (hot && hot.weight > 3 && Math.random() < 0.8) {
      const s = base('action', 9 + Math.random() * 5);
      s.spot = hot;
      s.actor = hot.actor?.alive ? hot.actor : null;
      s.realm = hot.realm;
      s.score = hot.weight;
      s.dist = hot.view?.dist ?? 16 + Math.random() * 10;
      s.height = hot.view?.height ?? 6 + Math.random() * 6;
      if (hot.view) {
        s.actor = null;
        s.spin *= 0.6;
        s.caption = hot.view.caption;
        return s;
      }
      const who = s.actor instanceof Person ? s.actor : null;
      s.caption = who ? `${who.name} · ${who.activity}` : `${hot.realm?.def.name ?? 'The void'} · Battle`;
      return s;
    }
    const transit = sim.people.filter((p) => p.isWielder && p.inTransit);
    const opts: ShotKind[] = ['establish', 'portrait', 'street', 'portrait'];
    if (!recent('universe')) opts.push('universe');
    if (transit.length && !recent('chase')) opts.push('chase', 'chase');
    const vistas = this.ctx.landscape?.vistas ?? [];
    if (vistas.length && !recent('vista')) opts.push('vista', 'vista');
    let kind = pick(opts);
    if (recent(kind) && kind !== 'portrait') kind = pick(opts);

    switch (kind) {
      case 'chase': {
        const p = pick(transit);
        const s = base('chase', 8);
        s.actor = p;
        s.caption = `${p.name} · ${p.activity}`;
        return s;
      }
      case 'vista': {
        const v = pick(vistas);
        const s = base('vista', 12);
        s.vista = v;
        s.dist = v.dist;
        s.height = v.height;
        s.spin *= 0.55;
        s.caption = v.name;
        return s;
      }
      case 'universe': {
        const s = base('universe', 11);
        s.dist = 2300 + Math.random() * 700;
        s.height = 900 + Math.random() * 700;
        s.spin = 0.03 * Math.sign(s.spin);
        s.caption = `The known world · ${sim.realms.length} realms, ${sim.land.cities.length} towns, ${sim.people.filter((p) => p.alive).length} souls`;
        return s;
      }
      case 'portrait': {
        const cands = sim.people.filter((p) => p.isWielder && p.alive && !p.inTransit);
        const p = pick(cands);
        const s = base('portrait', 8);
        s.actor = p;
        s.realm = p.realm;
        s.dist = 5.5 + Math.random() * 3;
        s.height = 1.6 + Math.random() * 1.5;
        if (p.realm.def.id === 'nexus' || Math.random() < 0.5) s.angle = this.inward(p);
        s.caption = `${p.name} · ${p.title} · ${p.activity}`;
        return s;
      }
      case 'street': {
        const cands = sim.people.filter((p) => p.kind === 'citizen' && p.alive && !p.inTransit);
        const p = pick(cands);
        const s = base('street', 8);
        s.actor = p;
        s.realm = p.realm;
        s.dist = 9 + Math.random() * 5;
        s.height = 2.2 + Math.random() * 2;
        s.angle = this.inward(p);
        s.caption = `${p.realm.def.name} · ${p.name}, ${p.title.toLowerCase()} · ${p.activity}`;
        return s;
      }
      case 'establish':
      default: {
        const r = pick(sim.realms);
        const s = base('establish', 11);
        s.realm = r;
        const wide = Math.random();
        if (r.def.place === 'cave') [s.dist, s.height] = [r.radius * (0.55 + wide * 0.25), 22 + Math.random() * 14];
        else if (r.def.place === 'sea') [s.dist, s.height] = [r.radius * (0.8 + wide * 0.2), 30 + Math.random() * 22];
        else [s.dist, s.height] = [r.radius * (1.05 + wide * 0.35), 45 + Math.random() * 50];
        s.caption = `${r.def.name} · ${r.def.subtitle}`;
        return s;
      }
    }
  }

  /** Desired camera for the current shot. Returns false if the shot is no longer valid. */
  private framing(s: Shot, dt: number): boolean {
    s.angle += s.spin * dt;
    const a = s.actor;
    switch (s.kind) {
      case 'universe':
        this.wantLook.set(0, 0, 0);
        this.wantPos.set(Math.cos(s.angle) * s.dist, s.height, Math.sin(s.angle) * s.dist);
        return true;
      case 'vista': {
        const v = s.vista!;
        this.wantLook.copy(v.look);
        this.wantPos.set(v.look.x + Math.cos(s.angle) * s.dist, v.look.y + s.height, v.look.z + Math.sin(s.angle) * s.dist);
        this.wantPos.y = Math.max(this.wantPos.y, this.ctx.sim.heightAt(this.wantPos.x, this.wantPos.z, this.wantLook.y) + 14);
        return true;
      }
      case 'establish': {
        const r = s.realm!;
        this.wantLook.copy(r.center).setY(r.center.y + 6);
        this.wantPos.set(r.center.x + Math.cos(s.angle) * s.dist, r.center.y + s.height, r.center.z + Math.sin(s.angle) * s.dist);
        return true;
      }
      case 'chase': {
        if (!a || !(a instanceof Person) || !a.inTransit) return false;
        this.wantLook.copy(a.pos);
        this.wantPos.copy(a.pos).add(new THREE.Vector3(Math.cos(s.angle) * 13, 5, Math.sin(s.angle) * 13));
        this.wantPos.y = Math.max(this.wantPos.y, this.ctx.sim.floorAt(this.wantPos.x, this.wantPos.z, this.wantPos.y) + 2);
        return true;
      }
      case 'action': {
        if (a && (!a.alive || a.hidden)) s.actor = null;
        const center = s.actor ? s.actor.center : s.spot!.pos;
        if (!s.actor && s.spot!.weight < 0.8) return false;
        this.wantLook.lerp(center, Math.min(1, dt * 3));
        if (s.t < 0.05) this.wantLook.copy(center);
        this.wantPos.set(this.wantLook.x + Math.cos(s.angle) * s.dist, this.wantLook.y + s.height, this.wantLook.z + Math.sin(s.angle) * s.dist);
        this.clearView();
        if (s.actor instanceof Person) this.caption = `${s.actor.name} · ${s.actor.activity}`;
        return true;
      }
      case 'portrait':
      case 'street': {
        if (!a || !a.alive || a.hidden) return false;
        this.wantLook.copy(a.center).setY(a.center.y + 0.3);
        this.wantPos.set(a.center.x + Math.cos(s.angle) * s.dist, a.pos.y + s.height, a.center.z + Math.sin(s.angle) * s.dist);
        this.clearView();
        if (a instanceof Person) {
          this.caption = s.kind === 'portrait'
            ? `${a.name} · ${a.title} · ${a.activity}`
            : `${a.realm.def.name} · ${a.name}, ${a.title.toLowerCase()} · ${a.activity}`;
        }
        return true;
      }
    }
  }

  /** Raise the shot until the terrain no longer blocks the line of sight. */
  private clearView(): void {
    const r = this.ctx.sim.realmAt(this.wantLook);
    if (!r) return;
    const p = this.wantPos;
    const l = this.wantLook;
    let lift = 0;
    for (let i = 1; i <= 10; i++) {
      const k = i / 11;
      const x = p.x + (l.x - p.x) * k;
      const z = p.z + (l.z - p.z) * k;
      if (!r.contains(x, z)) continue;
      const lineY = p.y + (l.y - p.y) * k;
      const g = r.height(x, z) + 0.9;
      if (g > lineY) lift = Math.max(lift, (g - lineY) / (1 - k));
    }
    p.y += Math.min(lift, 40) + this.occLift;
  }

  /**
   * Looks for realm decor (monoliths, buildings) between the camera and its subject, and grows a
   * lift while something is in the way. A realm is too much to check in one frame, so each look is
   * spread over as many as it needs.
   */
  private checkOcclusion(dt: number): void {
    this.occT -= dt;
    if (!this.occLeft.length) {
      if (this.occT > 0) return;
      this.occT = 0.25;
      const r = this.ctx.sim.realmAt(this.wantLook);
      if (!r || !this.shot || this.shot.kind === 'universe' || this.shot.kind === 'vista' || this.shot.kind === 'establish') {
        this.occLift = Math.max(0, this.occLift - 3);
        return;
      }
      const dir = this.ctx.camera.position.clone().sub(this.wantLook);
      const dist = dir.length();
      this.ray.set(this.wantLook, dir.normalize());
      this.ray.far = dist - 0.5;
      this.ray.near = 1.2;
      // The ground is one huge mesh; its height is much cheaper to ask for.
      for (let d = this.ray.near; d < this.ray.far; d += 1.5) {
        const p = this.ray.ray.at(d, this._fwd);
        if (r.contains(p.x, p.z) && p.y < r.height(p.x, p.z)) return this.sawOcclusion(true);
      }
      r.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !m.userData['ground'] && !Array.isArray(m.material) && !m.material.transparent) this.occLeft.push(m);
      });
    }
    const until = performance.now() + 1;
    while (this.occLeft.length) {
      if (this.ray.intersectObject(this.occLeft.pop()!, false).length) return this.sawOcclusion(true);
      if (performance.now() > until) return;
    }
    this.sawOcclusion(false);
  }

  private sawOcclusion(blocked: boolean): void {
    this.occLeft.length = 0;
    this.occLift = blocked ? Math.min(35, this.occLift + 4) : Math.max(0, this.occLift - 1);
  }
  /** Angle that puts the camera between a subject and the realm centre (clear of rim buildings). */
  private inward(a: Actor): number {
    const c = a.realm.plaza;
    return Math.atan2(c.z - a.pos.z, c.x - a.pos.x) + (Math.random() - 0.5) * 1.1;
  }

  // ---------------------------------------------------------------- update

  update(dt: number): void {
    const cam = this.ctx.camera;
    if (this.mode === 'director') this.updateDirector(dt);
    else this.updateUser(dt);
    // Keep the camera above the ground and the water.
    const g = this.ctx.sim.floorAt(cam.position.x, cam.position.z, cam.position.y) + 1.2;
    if (cam.position.y < g) cam.position.y = g;
    this.ctx.sim.keepInside(cam.position);
    this.keepOut(cam);
    // Screen shake.
    if (this.ctx.shake > 0) {
      const s = this.ctx.shake * 0.4;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.ctx.shake = Math.max(0, this.ctx.shake - dt * 1.5);
    }
  }

  /**
   * Nothing passes through the camera: near the ground it goes round walls, trees and people's
   * houses, and well above it draws nothing closer than it needs to, as what lies flat on far ground
   * flickers otherwise.
   */
  private keepOut(cam: THREE.PerspectiveCamera): void {
    const { sim } = this.ctx;
    const r = this.fly >= 1 ? sim.realmAt(cam.position) : null;
    const up = cam.position.y - sim.floorAt(cam.position.x, cam.position.z, cam.position.y);
    if (r && up < 4) r.obstacles.pushOut(cam.position, 0.5);
    const near = THREE.MathUtils.clamp((up - 45) * 0.012, 0.1, 3);
    if (Math.abs(near - cam.near) > cam.near * 0.08) {
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }

  private updateDirector(dt: number): void {
    const cam = this.ctx.camera;
    let s = this.shot;
    if (s) {
      s.t += dt;
      const hot = this.hottest();
      const interrupt = hot && s.kind !== 'action' && hot.weight > 8 && s.t > 2.5;
      const better = hot && s.kind === 'action' && hot !== s.spot && hot.weight > s.score * 2 && s.t > 4;
      if (s.t > s.dur || interrupt || better || !this.framing(s, dt)) s = null;
    }
    if (!s) {
      this.occLift = 0;
      this.occLeft.length = 0;
      s = this.chooseShot();
      this.shot = s;
      this.lastKinds.push(s.kind);
      if (this.lastKinds.length > 5) this.lastKinds.shift();
      if (s.kind === 'action' && s.spot) this.wantLook.copy(s.spot.pos);
      if (!this.framing(s, 0)) {
        this.shot = null;
        return;
      }
      this.caption = s.caption;
      this.beginFly();
    }
    if (this.fly >= 1) this.checkOcclusion(dt);
    this.apply(dt, cam);
  }

  private apply(dt: number, cam: THREE.PerspectiveCamera): void {
    const pos = this.freeFly ? this.freeFly.pos : this.wantPos;
    const look = this.freeFly ? this.freeFly.look : this.wantLook;
    if (this.fly < 1) {
      this.fly = Math.min(1, this.fly + dt / this.flyDur);
      const k = ease(this.fly);
      cam.position.lerpVectors(this.flyFromPos, pos, k);
      cam.position.y += Math.sin(k * Math.PI) * this.flyArc;
      this.look.lerpVectors(this.flyFromLook, look, Math.min(1, k * 1.3));
    } else {
      const f = 1 - Math.exp(-dt * 4);
      cam.position.lerp(pos, f);
      this.look.lerp(look, f);
    }
    cam.lookAt(this.look);
  }

  private updateUser(dt: number): void {
    const cam = this.ctx.camera;
    const p = this.followed;
    if (this.mode === 'follow') {
      if (!p?.alive) {
        if (p && !p.alive) this.caption = `${p.name} was derezzed`;
        this.setMode('free');
        return;
      }
      this.caption = `Following ${p.name} · ${p.activity}`;
    }
    if (this.escort) {
      const { pos, last } = this.escort;
      const d = this._want.subVectors(pos, last);
      last.copy(pos);
      if (d.lengthSq() < 2500) {
        if (this.freeFly) {
          this.freeFly.pos.add(d);
          this.freeFly.look.add(d);
        } else cam.position.add(d);
      }
      if (!this.freeFly && [...this.keys].some((k) => !k.startsWith('Shift'))) this.escort = null;
    }
    if (this.freeFly && this.fly < 1) {
      if (p) this.freeFly.look.copy(p.center);
      this.controls.enabled = false;
      this.apply(dt, cam);
      if (this.fly >= 1) {
        this.freeFly = null;
        if (this.mode === 'free') {
          this.syncAngles();
        } else {
          this.controls.enabled = true;
          this.controls.target.copy(this.look);
          if (p) this.prevTarget.copy(p.center);
        }
      }
      return;
    }
    if (this.mode === 'free') {
      this.updateFreeCam(dt);
      return;
    }
    if (p) {
      // Carry the orbit along with the followed person.
      const delta = p.center.clone().sub(this.prevTarget);
      if (delta.lengthSq() > 2500) delta.set(0, 0, 0);
      cam.position.add(delta);
      this.controls.target.copy(p.center);
      this.prevTarget.copy(p.center);
    }
    this.controls.update();
    this.look.copy(this.controls.target);
  }

  /** WASD fly-camera: W/S along the view, A/D strafe, Q/E down/up, Shift ×4. */
  private updateFreeCam(dt: number): void {
    const cam = this.ctx.camera;
    // Browsers sometimes ignore a lock request without any error: fall back after a moment.
    if (this.lockPendingAt && !this.mouseLocked && performance.now() - this.lockPendingAt > 500) this.onLockError();
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    cam.getWorldDirection(this._fwd);
    this._right.crossVectors(this._fwd, THREE.Object3D.DEFAULT_UP).normalize();
    const k = this.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const u = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const speed = 75 * (k.has('ShiftLeft') || k.has('ShiftRight') ? 5 : 1);
    this._want.set(0, 0, 0).addScaledVector(this._fwd, f).addScaledVector(this._right, r);
    this._want.y += u;
    if (this._want.lengthSq() > 1) this._want.normalize();
    this._want.multiplyScalar(speed);
    this.freeVel.lerp(this._want, 1 - Math.exp(-dt * 10));
    cam.position.addScaledVector(this.freeVel, dt);
    this.look.copy(cam.position).addScaledVector(this._fwd, 20);
  }
}
