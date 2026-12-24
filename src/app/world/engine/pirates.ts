/**
 * The war at sea. Pirates sail from a cove on an islet where the shipping lanes cross: they lie
 * in wait on the lanes, run down travellers and take what they carry, shell port towns, and bring
 * it all home to a hoard that pays for new ships. Each faction keeps a warship that patrols the
 * lanes, hunts pirates, fights the ships of factions it is at war with, and storms the cove when
 * the hoard has grown fat.
 *
 * Travellers are the simulation's own people on their way between realms (people.ts), so what is
 * stolen from them really is gone.
 */
import * as THREE from 'three';
import { Chart } from './chart';
import type { Ctx } from './ctx';
import { FACTIONS, type FactionDef } from './factions';
import { SEA, SIZE, type City } from './land';
import type { Person } from './people';
import { pickRace, raceName } from './races';
import { hull, painted, PAINT_INSTANCED, Sculpt, shape, shining, type V3 } from './shape';

type Duty = 'cruise' | 'chase' | 'board' | 'fight' | 'flee' | 'raid' | 'storm' | 'repair' | 'sunk';

const FLEET = 4;
const CREWED = ['Black Gull', 'Widow’s Laugh', 'Crimson Tide', 'Drowned Crown', 'Salt Devil', 'Grinning Jack', 'Moonless Night', 'Kraken’s Due'];
const NAVY: Record<string, string> = { cinder: 'Ashbringer', verdant: 'Green Lady', iron: 'Bulwark', veil: 'Whisper', tempest: 'Thunderhead' };
const TITLES = ['Captain', 'Captain', 'Mad', 'One-Eyed', 'Bloody', 'Old'];
/** Loot a pirate ship can hold before it must go home. */
const HOLD = 24;
/** A hoard this big brings the navies down on the cove. */
const FAT = 70;
const GUNS = 135;
const BALLS = 72;
/** Least distance between two ships. */
const BERTH = 27;

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();

function mate(s: Sculpt, x: number, y: number, z: number, coat: number, hat: number, yaw: number): void {
  s.rod(0.16, 0.27, 0.85, coat, [x, y + 0.75, z], [0, yaw, 0], 7).rod(0.1, 0.12, 0.45, 0x2a2420, [x - 0.1, y + 0.2, z], [0, 0, 0], 5).rod(0.1, 0.12, 0.45, 0x2a2420, [x + 0.1, y + 0.2, z], [0, 0, 0], 5);
  s.ball(0.16, [0xc89068, 0x8a5a3c, 0x6f9a48][Math.floor(Math.abs(x * 7 + z * 3)) % 3], [x, y + 1.36, z], 1, 1, 8);
  // A cocked hat.
  s.rod(0.24, 0.24, 0.05, hat, [x, y + 1.48, z], [0, yaw, 0], 3).rod(0.1, 0.15, 0.15, hat, [x, y + 1.56, z], [0, 0, 0], 7);
}

/** A sailing warship, bow toward +z, waterline at y 0. */
function shipShape(s: Sculpt, o: { len: number; masts: number; wood: number; dark: number; sail: number; emblem: number; coat: number; pirate: boolean }): void {
  const { len } = o;
  const beam = len * 0.25;
  const deck = 1.62;
  hull(s, len, beam, 2.25, 1.6, o.wood, 0x7a5c3c, o.dark);
  // Stern castle, with windows that catch the light, and a figurehead.
  s.box([beam * 0.8, 1.9, len * 0.2], o.wood, [0, deck + 0.95, -len * 0.4]).box([beam * 0.88, 0.16, len * 0.23], o.dark, [0, deck + 1.95, -len * 0.4]);
  s.tube([[0, 2.6, len * 0.52], [0, 3.4, len * 0.62], [0, 4.3, len * 0.72]], 0.16, o.dark, 6);
  if (o.pirate) s.ball(0.42, 0xe8e0cc, [0, 2.7, len * 0.56], [0.9, 1.1, 1]).ball(0.12, 0x140c0c, [0.15, 2.76, len * 0.56 + 0.34], 1, 1, 6).ball(0.12, 0x140c0c, [-0.15, 2.76, len * 0.56 + 0.34], 1, 1, 6).box([0.36, 0.14, 0.2], 0x140c0c, [0, 2.46, len * 0.56 + 0.3]);
  else s.rod(0, 0.4, 1.5, o.emblem, [0, 2.8, len * 0.57], [1.1, 0, 0], 6);
  // Guns, run out.
  for (let i = 0; i < 5; i++) for (const x of [-1, 1]) s.rod(0.13, 0.17, 1.3, 0x20222a, [x * beam * 0.47, 1.35, len * (-0.2 + i * 0.1)], [0, 0, Math.PI / 2], 7);
  for (let i = 0; i < o.masts; i++) {
    const z = len * (o.masts === 3 ? [0.26, 0, -0.27][i] : [0.2, -0.13][i]);
    const h = len * (i === 1 || o.masts === 2 ? 0.72 : 0.62);
    s.rod(0.14, 0.24, h, o.dark, [0, deck + h / 2, z], [0, 0, 0], 7);
    const rows = 3;
    for (let k = 0; k < rows; k++) {
      const w = beam * (1.75 - k * 0.36);
      const top = deck + h * (0.44 + k * 0.235);
      const drop = h * 0.2;
      s.rod(0.08, 0.08, w * 1.08, o.dark, [0, top, z + 0.2], [0, 0, Math.PI / 2], 5);
      s.cloth(w, drop, 0.95, k === 1 ? o.emblem : o.sail, [0, top, z + 0.25], undefined, 0.88);
    }
    s.cloth(1.7, 0.95, 0.2, o.pirate ? 0x101014 : o.emblem, [0.9, deck + h + 0.55, z], [0, 0, 0]);
    // Shrouds.
    for (const x of [-1, 1]) for (const d of [-0.9, 0.9]) s.tube([[x * beam * 0.46, deck + 0.4, z + d], [x * beam * 0.2, deck + h * 0.5, z + d * 0.4], [0, deck + h * 0.92, z]], 0.03, 0x2a2018, 3);
  }
  if (o.pirate) {
    // The skull on the great sail.
    const z = len * 0.2 + 1.38;
    const y = deck + len * 0.72 * 0.61;
    s.ball(0.62, 0xeee6d2, [0, y, z], [1, 1, 0.22]).box([0.6, 0.42, 0.18], 0xeee6d2, [0, y - 0.6, z]);
    for (const x of [-1, 1]) s.ball(0.17, 0x100808, [x * 0.24, y, z + 0.13], [1, 1.1, 0.4], 1, 7).rod(0.07, 0.07, 2.3, 0xeee6d2, [0, y - 1, z - 0.05], [0, 0, x * 1.1], 5);
  }
  const at: V3[] = [[0.9, deck, len * 0.1], [-1, deck, 0], [1.1, deck, -len * 0.16], [-0.8, deck, len * 0.28], [0, deck + 2.03, -len * 0.4], [-1.2, deck + 2.03, -len * 0.34]];
  at.forEach((p, i) => mate(s, p[0], p[1], p[2], i === 4 ? o.emblem : o.coat, i === 4 ? 0x15151a : o.pirate ? 0x3a1414 : o.emblem, i * 1.3));
}

function lights(s: Sculpt, len: number, color: number): void {
  const beam = len * 0.25;
  for (const x of [-1, 1]) s.ball(0.2, color, [x * beam * 0.36, 4.35, -len * 0.5], 1, 3.2, 7);
  for (let i = 0; i < 4; i++) s.box([0.34, 0.42, 0.06], color, [(i - 1.5) * beam * 0.19, 2.7, -len * 0.503], [0, 0, 0], 1.7);
}

export class Ship {
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  hull = 1;
  duty: Duty = 'cruise';
  dutyT = 0;
  thinkT = Math.random();
  reload = Math.random() * 3;
  plunder = 0;
  sunk = 0;
  prey: Person | null = null;
  /** When it will next look for a prize: a crew that has just been paid drinks first. */
  idleTill = 0;
  foe: Ship | null = null;
  town: City | null = null;
  dest: { x: number; z: number };
  captain: string;
  /** Slides sideways into broadsides: which way round its enemy it goes. */
  side = Math.random() < 0.5 ? 1 : -1;
  readonly pos = new THREE.Vector3();
  readonly group = new THREE.Group();
  private bob = Math.random() * 9;

  constructor(public name: string, readonly navy: FactionDef | null, readonly home: { x: number; z: number }) {
    this.dest = home;
    this.x = home.x;
    this.z = home.z;
    this.captain = Ship.newCaptain(navy);
    const pirate = !navy;
    const len = pirate ? 23 : 28;
    const key = `ship-${navy?.id ?? 'pirate'}`;
    const body = painted(shape(key, (s) => shipShape(s, pirate
      ? { len, masts: 2, wood: 0x3a2820, dark: 0x1e1614, sail: 0x5a1c1c, emblem: 0x1a1a20, coat: 0x6a4a34, pirate }
      : { len, masts: 3, wood: 0x6a4a30, dark: 0x3a2a20, sail: 0xe6dfcc, emblem: navy.color, coat: navy.color, pirate })));
    const glow = shining(shape(key + '-lights', (s) => lights(s, len, pirate ? 0xff5a2a : 0xffd890)));
    this.group.add(body, glow);
  }

  static newCaptain(navy: FactionDef | null): string {
    const race = pickRace(navy ? navy.homes[0] : 'nexus', true);
    return `${navy ? 'Admiral' : pick(TITLES)} ${raceName(race)}`;
  }

  get pirate(): boolean {
    return !this.navy;
  }

  get afloat(): boolean {
    return this.duty !== 'sunk';
  }

  dist(o: { x: number; z: number }): number {
    return Math.hypot(o.x - this.x, o.z - this.z);
  }

  set(d: Duty): void {
    if (this.duty === d) return;
    this.duty = d;
    this.dutyT = 0;
  }

  /** What it is doing, for the captions and the list. */
  get activity(): string {
    switch (this.duty) {
      case 'chase': return `Running down ${this.prey?.name ?? 'a sail'}`;
      case 'board': return `Boarding ${this.prey?.name ?? 'a prize'}`;
      case 'fight': return `In battle with the ${this.foe?.name ?? 'enemy'}`;
      case 'flee': return this.pirate ? 'Running for the cove' : 'Limping home';
      case 'raid': return `Shelling ${this.town?.name ?? 'a port'}`;
      case 'storm': return 'Sailing against the pirate cove';
      case 'repair': return this.pirate ? 'Unloading at the cove' : 'Under repair';
      case 'sunk': return 'Lost with all hands';
      default: return this.pirate ? 'Lying in wait on the lanes' : 'On patrol';
    }
  }

  pose(t: number): void {
    const { group } = this;
    this.pos.set(this.x, SEA, this.z);
    const down = this.sunk;
    group.position.set(this.x, SEA + Math.sin(t * 0.7 + this.bob) * 0.22 - down * down * 16, this.z);
    group.rotation.set(Math.sin(t * 0.55 + this.bob) * 0.025 - down * 0.5, this.yaw, Math.sin(t * 0.8 + this.bob * 2) * 0.045 + down * 0.7, 'YXZ');
  }
}

interface Ball {
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  hit: Ship | null;
  power: number;
  by: Ship;
}

export interface PiratesSave {
  hoard: number;
  taken: number;
  sunk: number;
  ships: { name: string; captain: string; plunder: number }[];
}

export class Pirates {
  readonly ships: Ship[] = [];
  readonly chart: Chart;
  /** Where the cove opens on the sea, and the middle of its islet. */
  readonly cove: { x: number; z: number };
  readonly isle = new THREE.Vector3(440, 0, 260);
  hoard = 12;
  /** All that was ever stolen, and pirate ships sent to the bottom. */
  taken = 0;
  sunk = 0;
  private readonly lanes: { x: number; z: number }[] = [];
  private readonly ports: { city: City; x: number; z: number }[] = [];
  private readonly robbed = new WeakMap<Person, number>();
  private readonly balls: Ball[] = [];
  private readonly shot: THREE.InstancedMesh;
  private readonly chests: THREE.Mesh;
  private raidAt = 200 + Math.random() * 200;
  private stormAt = 0;
  private quietUntil = 0;

  constructor(private readonly ctx: Ctx, save?: PiratesSave) {
    const { land } = ctx.sim;
    this.chart = new Chart(SIZE, 32, (x, z) => {
      for (const u of [-16, 0, 16]) for (const v of [-16, 0, 16]) if (land.height(x + u, z + v) > SEA - 2) return false;
      return true;
    });
    this.cove = this.chart.nearest(this.isle.x, this.isle.z)!;
    this.isle.y = land.height(this.isle.x, this.isle.z);
    const reach = (x: number, z: number) => {
      const p = this.chart.nearest(x, z, 420);
      return p && this.chart.reachable(p.x, p.z, this.cove.x, this.cove.z) ? p : null;
    };
    // The lanes: a few points along every stretch of route that crosses open water.
    for (const r of land.routes) {
      const sea = r.points.filter((p) => p.way === 'sea');
      for (const k of [0.3, 0.5, 0.7]) {
        const q = sea[Math.floor(sea.length * k)];
        const p = q && sea.length > 8 ? reach(q.x, q.z) : null;
        if (p) this.lanes.push(p);
      }
    }
    if (!this.lanes.length) this.lanes.push(this.cove);
    for (const city of land.cities) {
      const p = city.port ? reach(city.x + Math.cos(city.quay) * city.r * 1.7, city.z + Math.sin(city.quay) * city.r * 1.7) : null;
      if (p) this.ports.push({ city, ...p });
    }
    for (let i = 0; i < FLEET; i++) this.launch(new Ship(CREWED[i], null, this.cove), i);
    FACTIONS.forEach((f, i) => this.launch(new Ship(NAVY[f.id], f, this.ports[i % Math.max(1, this.ports.length)] ?? this.cove), i));

    this.shot = new THREE.InstancedMesh(shape('cannonball', (s) => s.ball(0.24, 0x16161a, [0, 0, 0], 1, 1, 8)), PAINT_INSTANCED, BALLS);
    this.shot.count = 0;
    this.shot.frustumCulled = false;
    ctx.scene.add(this.shot);
    this.chests = this.buildCove();
    if (save && typeof save === 'object') {
      this.hoard = Math.max(0, Math.min(400, Number(save.hoard) || 0));
      this.taken = Math.max(0, Number(save.taken) || 0);
      this.sunk = Math.max(0, Number(save.sunk) || 0);
      (Array.isArray(save.ships) ? save.ships : []).slice(0, FLEET).forEach((q, i) => {
        if (typeof q?.name === 'string') this.ships[i].name = q.name;
        if (typeof q?.captain === 'string') this.ships[i].captain = q.captain;
        this.ships[i].plunder = Math.max(0, Math.min(HOLD, Number(q?.plunder) || 0));
      });
    }
    this.poseHoard();
    // Lie in wait from the start, not in a row at the cove.
    for (const s of this.ships) {
      const p = pick(this.lanes);
      if (Math.random() < 0.7) [s.x, s.z] = [p.x, p.z];
      s.dest = pick(this.lanes);
      s.pose(0);
    }
  }

  private launch(s: Ship, i: number): void {
    s.yaw = i * 1.7;
    this.ships.push(s);
    this.ctx.scene.add(s.group);
  }

  /** The pirates' cove: huts, a skull gate, a watch-fire, a jetty and the hoard. */
  private buildCove(): THREE.Mesh {
    const { land } = this.ctx.sim;
    const toSea = Math.atan2(this.cove.x - this.isle.x, this.cove.z - this.isle.z);
    const g = new THREE.Group();
    // Stand on the shoulder of the islet that faces the water.
    let r = 0;
    while (r < 110 && land.height(this.isle.x + Math.sin(toSea) * r, this.isle.z + Math.cos(toSea) * r) > SEA + 3) r += 3;
    r = Math.max(0, r - 14);
    const cx = this.isle.x + Math.sin(toSea) * r;
    const cz = this.isle.z + Math.cos(toSea) * r;
    const c = Math.cos(toSea);
    const n = Math.sin(toSea);
    const up = (x: number, z: number) => land.height(cx + x * c + z * n, cz - x * n + z * c);
    const s = new Sculpt();
    const l = new Sculpt();
    const wood = 0x4a3424;
    for (const [x, z, yaw] of [[-12, -4, 0.5], [12, -6, -0.6], [-19, 5, 1.2], [20, 3, -1.3]] as const) {
      const y = up(x, z);
      s.box([5, 2.8, 4.2], wood, [x, y + 1.3, z], [0, yaw, 0]).add(new THREE.CylinderGeometry(0, 3.9, 2.4, 4).rotateY(Math.PI / 4), 0x7a6238, [x, y + 3.8, z], [0, yaw, 0]);
      l.box([0.9, 1, 0.12], 0xffa040, [x + Math.sin(yaw) * 2.13, y + 1.5, z + Math.cos(yaw) * 2.13], [0, yaw, 0], 2);
    }
    // The skull gate.
    const gy = up(0, 2);
    s.ball(3.4, 0xd8ceb4, [0, gy + 6.4, 2], [1, 0.95, 0.9], 1, 16).box([3.6, 1.6, 2.6], 0xd8ceb4, [0, gy + 3.6, 2.8]);
    for (const x of [-1, 1]) {
      s.ball(0.95, 0x120a0a, [x * 1.25, gy + 6.6, 4.6], [1, 1.1, 0.5]).rod(0.35, 0.5, 5.4, 0xc8bea4, [x * 2.6, gy + 1.4, 2.4], [0, 0, x * -0.12], 7);
      l.ball(0.42, 0xff3a1a, [x * 1.25, gy + 6.6, 5], 1, 3, 8);
      s.rod(0.1, 0.14, 8, wood, [x * 5.5, up(x * 5.5, 5) + 4, 5], [0, 0, 0], 6).cloth(2.2, 3, 0.4, 0x141418, [x * 5.5 + 1.1, up(x * 5.5, 5) + 7.8, 5]);
    }
    s.rod(0, 0.35, 0.7, 0x120a0a, [0, gy + 5.4, 5], [0, 0, 0], 4);
    // Jetty out to the ships.
    for (let i = 0; i < 9; i++) {
      const z = 13 + i * 4;
      s.box([3, 0.25, 4.05], 0x6a5038, [0, SEA + 1.7, z]);
      for (const x of [-1.3, 1.3]) s.rod(0.17, 0.2, 7, wood, [x, SEA - 1.2, z], [0, 0, 0], 6);
    }
    const fy = up(-6, 8);
    s.rod(1.1, 1.4, 0.7, 0x5a5650, [-6, fy + 0.3, 8], [0, 0, 0], 9);
    l.rod(0, 0.8, 2, 0xff7a20, [-6, fy + 1.5, 8], [0, 0, 0], 7, 2.6);
    for (const [x, z] of [[6, 9], [7.4, 7.6], [6.8, 11]] as const) s.rod(0.55, 0.55, 1.2, 0x5a3c24, [x, up(x, z) + 0.5, z], [0, 0, 0], 9);
    const place = (m: THREE.Mesh) => {
      m.position.set(cx, 0, cz);
      m.rotation.y = toSea;
      g.add(m);
      return m;
    };
    place(painted(s.build()));
    place(shining(l.build()));
    const t = new Sculpt();
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const d = Math.sqrt(i) * 0.48;
      t.ball(0.62, i % 5 ? 0xe8b030 : 0xf4d870, [Math.cos(a) * d, Math.max(0, 1.1 - d * 0.42), Math.sin(a) * d], [1, 0.55, 1], 1, 7);
    }
    for (const [x, z, y] of [[-2.6, 0.6, 0.4], [2.4, -0.8, -0.5], [0.4, 2.5, 0.1]] as const) t.box([1.5, 0.8, 1], 0x6a4020, [x, 0.4, z], [0, y, 0]).box([1.56, 0.14, 1.06], 0xc89030, [x, 0.62, z], [0, y, 0]);
    const chests = painted(t.build());
    const [hx, hz] = [0, -4];
    chests.position.set(cx + hx * c + hz * n, up(hx, hz) + 0.05, cz - hx * n + hz * c);
    g.add(chests);
    this.ctx.scene.add(g);
    this.fire.set(cx - 6 * c + 8 * n, fy + 2.4, cz + 6 * n + 8 * c);
    this.ctx.landscape?.emitters.push({ pos: this.fire, kind: 'smoke', rate: 3 });
    this.ctx.landscape?.vistas.push({ name: 'Skull Cove · where the pirates keep their hoard', look: new THREE.Vector3(cx, up(0, 0) + 5, cz), dist: 74, height: 20 });
    this.den.set(cx, up(0, 0) + 5, cz);
    return chests;
  }
  private readonly fire = new THREE.Vector3();
  /** The middle of the cove, for the camera. */
  readonly den = new THREE.Vector3();

  private poseHoard(): void {
    this.chests.scale.setScalar(0.35 + Math.min(1.5, this.hoard / 70));
  }

  // ------------------------------------------------------------------ time

  update(dt: number): void {
    this.fendOff(dt);
    for (const s of this.ships) {
      s.dutyT += dt;
      if (!s.afloat) this.founder(s, dt);
      else {
        s.reload -= dt;
        s.thinkT -= dt;
        if (s.thinkT <= 0) {
          s.thinkT = 0.5 + Math.random() * 0.3;
          this.think(s);
        }
        this.sail(s, dt);
        this.act(s, dt);
      }
      s.pose(this.ctx.time);
      const d = s.pos.distanceTo(this.ctx.camera.position);
      s.group.visible = s.sunk < 1 && d < 3200;
      if (d < 420 && s.speed > 3 && s.sunk === 0 && Math.random() < dt * 9) {
        _v.set(s.x - Math.sin(s.yaw) * 12, SEA + 0.2, s.z - Math.cos(s.yaw) * 12);
        this.ctx.smoke.emit({ pos: _v, count: 2, spread: 2, speed: 0.5, color: 0xc4d8e4, size: 0.9, sizeEnd: 4, life: 2.6, drag: 1 });
      }
    }
    this.fly(dt);
  }

  /** Ships that come too close push each other off, so hulls never pass through one another. */
  private fendOff(dt: number): void {
    const { ships, chart } = this;
    for (let i = 0; i < ships.length; i++) {
      for (let j = i + 1; j < ships.length; j++) {
        const a = ships[i];
        const b = ships[j];
        const d = a.dist(b);
        if (d > BERTH || !a.afloat || !b.afloat) continue;
        // Exactly on top of each other (two launched together): any direction will do.
        const ux = d > 0.01 ? (a.x - b.x) / d : Math.sin(i + j);
        const uz = d > 0.01 ? (a.z - b.z) / d : Math.cos(i + j);
        const k = Math.min(1, dt) * (4 + (BERTH - d) * 0.8);
        for (const [s, way] of [[a, k], [b, -k]] as const) {
          if (!chart.sailable(s.x + ux * way, s.z + uz * way)) continue;
          s.x += ux * way;
          s.z += uz * way;
        }
      }
    }
  }

  private founder(s: Ship, dt: number): void {
    s.speed = 0;
    s.sunk = Math.min(1, s.sunk + dt / 9);
    // Pirates buy another ship from the hoard, or wait until they can steal one.
    const wait = s.pirate ? (this.hoard >= 18 ? 90 : 260) : 220;
    if (s.dutyT < wait) return;
    if (s.pirate) {
      if (this.hoard >= 18) this.hoard -= 15;
      const used = new Set(this.ships.map((q) => q.name));
      s.name = CREWED.find((n) => !used.has(n)) ?? s.name;
      s.captain = Ship.newCaptain(null);
      this.poseHoard();
      this.ctx.sim.event('pirate', `${s.captain} launched the ${s.name} from Skull Cove`, '#ff8a5a', null);
    }
    s.sunk = 0;
    s.hull = 1;
    s.plunder = 0;
    [s.x, s.z] = [s.home.x, s.home.z];
    s.set('cruise');
    s.dest = pick(this.lanes);
  }

  private think(s: Ship): void {
    const { sim } = this.ctx;
    const f = sim.society.factions;
    // Badly holed: get away.
    if (s.hull < 0.42 && s.duty !== 'flee' && s.duty !== 'repair') {
      this.letGo(s);
      s.set('flee');
    }
    if (s.duty === 'flee' || s.duty === 'repair') {
      s.dest = s.home;
      if (s.duty === 'flee' && s.dist(s.home) < 45) s.set('repair');
      return;
    }
    // Enemies in sight.
    let foe: Ship | null = null;
    let bd = s.duty === 'fight' ? 460 : 330;
    for (const o of this.ships) {
      if (o === s || !o.afloat || !(s.pirate !== o.pirate || (s.navy && f.atWar(s.navy, o.navy)))) continue;
      const d = s.dist(o);
      // A beaten ship that has opened the distance is let go.
      if (d > 85 && (o.duty === 'flee' || o.duty === 'repair')) continue;
      if (d < bd) {
        bd = d;
        foe = o;
      }
    }
    if (foe && (s.navy || bd < 210 || s.duty === 'fight')) {
      if (s.pirate && s.plunder > HOLD * 0.6 && s.hull < 0.7) {
        this.letGo(s);
        s.set('flee');
        return;
      }
      if (s.duty !== 'fight' || s.foe !== foe) {
        const news = s.duty !== 'fight' && foe.foe !== s;
        this.letGo(s);
        s.foe = foe;
        s.set('fight');
        // Skirmishes are common: only some of them make the chronicle.
        if (news && sim.time > this.quietUntil) {
          this.quietUntil = sim.time + 75;
          sim.event(s.pirate || foe.pirate ? 'pirate' : 'war', `The ${s.name}${s.navy ? ` of the ${s.navy.name}` : ''} opened fire on the ${foe.pirate ? 'pirate ship ' : ''}${foe.name}`, s.navy?.css ?? '#ff8a5a', null);
          sim.ping(s.pos, 9, null, null, { dist: 78, height: 26, caption: `The ${s.name} against the ${foe.name}` });
        }
      }
      return;
    }
    if (s.duty === 'fight') {
      s.foe = null;
      s.set('cruise');
    }
    if (s.pirate) this.scheme(s);
    else this.patrol(s);
  }

  private scheme(s: Ship): void {
    const { sim } = this.ctx;
    if (s.duty === 'chase' || s.duty === 'board') {
      const p = s.prey;
      if (!p || !p.alive || !p.atSea || s.dutyT > 75 || s.dist(p.pos) > 520) {
        this.letGo(s);
        s.set('cruise');
      }
      return;
    }
    if (s.duty === 'raid') return;
    if (s.plunder >= HOLD) {
      s.set('flee');
      return;
    }
    let prey: Person | null = null;
    let bd = 340;
    if (sim.time > s.idleTill) for (const p of sim.people) {
      if (!p.alive || !p.atSea || sim.time < (this.robbed.get(p) ?? -1)) continue;
      const d = s.dist(p.pos) * (p.carry ? 0.6 : 1) * (p.isWielder ? 1.3 : 1);
      if (d < bd && !this.ships.some((o) => o !== s && o.prey === p)) {
        bd = d;
        prey = p;
      }
    }
    if (prey) {
      s.prey = prey;
      s.set('chase');
      return;
    }
    // Now and then a port town will do.
    if (sim.time > this.raidAt && this.ports.length && s.hull > 0.75) {
      this.raidAt = sim.time + 420 + Math.random() * 420;
      const port = pick(this.ports);
      s.town = port.city;
      s.dest = port;
      s.set('raid');
      return;
    }
    if (s.dist(s.dest) < 60 || s.dutyT > 150) {
      s.dest = pick(this.lanes);
      s.dutyT = 0;
    }
  }

  private patrol(s: Ship): void {
    const { sim } = this.ctx;
    // A port under fire brings whoever is nearest.
    const raider = this.ships.find((o) => o.duty === 'raid' && o.dist(o.dest) < 80);
    if (raider && s.dist(raider) < 1500) {
      s.dest = raider.dest;
      return;
    }
    if (s.duty === 'storm') {
      if (s.dist(this.cove) < 60) this.sack(s);
      return;
    }
    if (this.hoard > FAT && sim.time > this.stormAt && s.hull > 0.8) {
      this.stormAt = sim.time + 300;
      s.dest = this.cove;
      s.set('storm');
      sim.event('pirate', `The ${s.navy!.name} sent the ${s.name} against the pirates’ cove`, s.navy!.css, null);
      return;
    }
    if (s.dist(s.dest) < 60 || s.dutyT > 200) {
      s.dest = Math.random() < 0.75 ? pick(this.lanes) : s.home;
      s.dutyT = 0;
    }
  }

  /** The cove falls: the navy carries off most of the hoard to its own people. */
  private sack(s: Ship): void {
    const { sim } = this.ctx;
    const got = Math.round(this.hoard * 0.75);
    this.hoard -= got;
    this.poseHoard();
    const mine = sim.realms.filter((r) => sim.society.factions.holder(r.def.id) === s.navy).map((r) => sim.society.tribeOf(r));
    for (const t of mine) for (const r of ['food', 'aether'] as const) t.add(r, got / mine.length / 2);
    this.ctx.fx.sphere(this.den, 0xff8a3a, 12, 0.8);
    this.ctx.glow.emit({ pos: this.den, count: 60, speed: 9, spread: 6, color: 0xffa040, color2: 0x661100, size: 0.7, life: 1.4, intensity: 3, gravity: 4 });
    sim.event('victory', `The ${s.name} stormed Skull Cove and carried off ${got} of the hoard for the ${s.navy!.name}`, s.navy!.css, null);
    sim.ping(this.den, 11, null, null, { dist: 70, height: 24, caption: 'Skull Cove burns' });
    s.set('cruise');
    s.dest = s.home;
  }

  private letGo(s: Ship): void {
    s.prey = null;
    s.foe = null;
    s.town = null;
  }

  // ------------------------------------------------------------------ sailing

  private sail(s: Ship, dt: number): void {
    let to: { x: number; z: number } | null = null;
    let pace = s.navy ? 13 : 13.5;
    const quarry = s.duty === 'chase' || s.duty === 'board' ? s.prey?.pos : s.duty === 'fight' ? s.foe : null;
    if (quarry) {
      const d = s.dist(quarry);
      if (s.duty === 'fight') {
        // Circle at gun range, broadside on.
        const a = Math.atan2(s.x - quarry.x, s.z - quarry.z) + s.side * 0.55;
        const r = Math.max(48, Math.min(72, d - 12));
        to = { x: quarry.x + Math.sin(a) * r, z: quarry.z + Math.cos(a) * r };
        pace = d > 130 ? 14 : 9;
        if (!this.chart.clear(s.x, s.z, to.x, to.z)) {
          s.side = -s.side;
          to = null;
        }
      } else {
        to = quarry;
        // A witch-wind for the chase, then ease alongside.
        pace = d > 60 ? 27 : Math.max(2, Math.min(15, (d - 7) * 0.8));
        if (!this.chart.clear(s.x, s.z, to.x, to.z) && d > 40) to = null;
      }
    } else if (s.duty === 'flee') pace = 15.5;
    else if (s.duty === 'repair') pace = 0;
    else if (s.duty === 'raid' && s.dist(s.dest) < 40) pace = 0;
    to ??= this.chart.steer(s.x, s.z, s.dest.x, s.dest.z);
    if (!to) {
      // Nowhere to go from here (driven aground): put back to the nearest deep water.
      const p = this.chart.nearest(s.x, s.z);
      if (p) [s.x, s.z] = [p.x, p.z];
      s.dest = pick(this.lanes);
      return;
    }
    const want = Math.atan2(to.x - s.x, to.z - s.z);
    const turn = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
    s.yaw += Math.max(-1, Math.min(1, turn * 1.6)) * dt * (pace > 20 ? 1 : 0.55);
    // Slow in tight turns.
    const top = pace * Math.max(0.2, Math.cos(Math.min(1.5, Math.abs(turn))));
    s.speed += (top - s.speed) * Math.min(1, dt * 0.6);
    const x = s.x + Math.sin(s.yaw) * s.speed * dt;
    const z = s.z + Math.cos(s.yaw) * s.speed * dt;
    if (this.chart.sailable(x, z) || !this.chart.sailable(s.x, s.z)) {
      s.x = x;
      s.z = z;
    } else {
      // Fend off the shallows: hold here while the bow comes round.
      s.speed *= Math.max(0, 1 - dt * 3);
      const k = Math.min(1, dt * 0.4);
      const c = this.chart.steer(s.x, s.z, s.dest.x, s.dest.z);
      if (c) {
        s.x += Math.sign(c.x - s.x) * k * 4;
        s.z += Math.sign(c.z - s.z) * k * 4;
      }
    }
  }

  private act(s: Ship, dt: number): void {
    const { sim } = this.ctx;
    switch (s.duty) {
      case 'repair':
        s.hull = Math.min(1, s.hull + dt / 45);
        if (s.pirate && s.plunder > 0) {
          this.hoard += s.plunder;
          sim.event('pirate', `The ${s.name} came home to Skull Cove with ${Math.round(s.plunder)} in plunder`, '#ff8a5a', null);
          s.plunder = 0;
          this.poseHoard();
        }
        if (s.hull >= 1) {
          s.set('cruise');
          s.dest = pick(this.lanes);
        }
        return;
      case 'chase': {
        const p = s.prey;
        if (!p) return;
        const d = s.dist(p.pos);
        // Shots across the bow bring a small boat almost to a stop.
        if (d < GUNS * 1.5 && s.reload <= 0) {
          s.reload = 2.6;
          p.snag(6);
          _w.set(p.pos.x + Math.sin(s.yaw) * 9, SEA, p.pos.z + Math.cos(s.yaw) * 9);
          this.fire1(s, _w, null, 2);
        }
        if (d < 15) {
          s.set('board');
          sim.ping(p.pos, 9, p, null, { dist: 46, height: 14, caption: `Pirates of the ${s.name} board ${p.name}’s boat` });
        }
        return;
      }
      case 'board': {
        const p = s.prey;
        if (!p) return;
        p.snag(1);
        if (Math.random() < dt * 5) this.ctx.glow.emit({ pos: p.center, count: 6, speed: 4, spread: 1.5, color: 0xffd080, color2: 0xff5500, size: 0.2, life: 0.5, intensity: 3 });
        if (s.dutyT > 5) this.settle(s, p);
        return;
      }
      case 'fight':
        if (s.foe && s.reload <= 0 && s.dist(s.foe) < GUNS) {
          s.reload = 3 + Math.random() * 1.4;
          this.broadside(s, s.foe);
        }
        return;
      case 'raid': {
        const c = s.town;
        if (!c || s.dist(s.dest) > 90) {
          if (s.dutyT > 400) s.set('cruise');
          else if (s.dist(s.dest) <= 90) s.dutyT = 0;
          return;
        }
        if (s.reload > 0) return;
        s.reload = 2.2;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * c.r * 0.7;
        _w.set(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
        _w.y = this.ctx.sim.land.height(_w.x, _w.z) + 1;
        this.fire1(s, _w, null, 3);
        s.plunder += 1;
        if (s.plunder >= HOLD || s.dutyT > 420 || (this.shelled += 1) > 12) {
          this.shelled = 0;
          this.taken += 12;
          sim.event('pirate', `The ${s.name} shelled ${c.name} until the town paid ${s.captain} to leave`, '#ff8a5a', null);
          s.town = null;
          s.set('flee');
        } else if (this.shelled === 1) {
          sim.event('pirate', `${s.captain} of the ${s.name} is shelling ${c.name}`, '#ff8a5a', null);
          sim.ping(s.pos, 10, null, null, { dist: 90, height: 34, caption: `The ${s.name} shells ${c.name}` });
        }
        return;
      }
    }
  }
  private shelled = 0;

  /** How a boarding ends: a wielder may throw them back; anyone else pays. */
  private settle(s: Ship, p: Person): void {
    const { sim } = this.ctx;
    this.robbed.set(p, sim.time + 480);
    s.idleTill = sim.time + 100 + Math.random() * 100;
    this.letGo(s);
    s.set('cruise');
    s.dest = pick(this.lanes);
    const mettle = p.kind === 'mentor' ? 0.97 : p.isWielder ? 0.3 + 0.35 * (p.hp / p.maxHp) + Math.min(0.2, (p.wins + p.kills * 0.1) * 0.01) : 0;
    if (Math.random() < mettle) {
      s.hull -= 0.3;
      this.ctx.fx.ring(p.pos, p.color, 9, 0.7);
      this.ctx.fx.sphere(_v.copy(s.pos).setY(SEA + 3), p.color, 5, 0.5);
      sim.event('victory', `${p.name} threw the pirates of the ${s.name} back into the sea`, p.css, null);
      if (s.hull <= 0) this.sink(s, null);
      return;
    }
    const tribe = sim.society.tribeOf(p.home);
    const lost = p.robbed(this.ctx);
    // Nothing worth taking: their people pay a ransom.
    const got = lost ? lost.amount : Math.min(6, tribe.take('aether', 6)) || 2;
    s.plunder += got;
    this.taken += got;
    sim.event('pirate', lost ? `${s.captain} took ${lost.amount} ${lost.kind} from ${p.name}` : `${s.captain} held ${p.name} to ransom; the ${tribe.name} paid`, '#ff8a5a', null);
  }

  // ------------------------------------------------------------------ gunnery

  private broadside(s: Ship, at: Ship): void {
    const strength = s.navy ? 0.85 + 0.12 * this.ctx.sim.society.factions.realmsOf(s.navy).length : 1;
    for (let i = 0; i < 3; i++) {
      const hit = Math.random() < 0.52;
      const miss = hit ? 2 : 11;
      _w.set(at.x + Math.sin(at.yaw) * (i - 1) * 6 + (Math.random() - 0.5) * miss, SEA + (hit ? 2.2 : 0), at.z + Math.cos(at.yaw) * (i - 1) * 6 + (Math.random() - 0.5) * miss);
      this.fire1(s, _w, hit ? at : null, 1, 0.04 * strength, (i - 1) * 4.5);
    }
  }

  private fire1(s: Ship, to: THREE.Vector3, hit: Ship | null, n: number, power = 0, along = 0): void {
    const out = Math.sign(Math.sin(Math.atan2(to.x - s.x, to.z - s.z) - s.yaw)) || 1;
    for (let i = 0; i < n && this.balls.length < BALLS; i++) {
      const from = new THREE.Vector3(s.x + Math.sin(s.yaw) * (along + i * 4) + Math.cos(s.yaw) * out * 3.6, SEA + 1.6, s.z + Math.cos(s.yaw) * (along + i * 4) - Math.sin(s.yaw) * out * 3.6);
      const goal = to.clone();
      if (i) goal.add(_v.set((Math.random() - 0.5) * 9, 0, (Math.random() - 0.5) * 9));
      this.balls.push({ from, to: goal, t: -Math.random() * 0.35, dur: 0.35 + from.distanceTo(goal) / 62, hit: i ? null : hit, power, by: s });
      if (from.distanceTo(this.ctx.camera.position) < 600) {
        this.ctx.smoke.emit({ pos: from, count: 7, speed: 2, spread: 0.6, vel: _v.set(Math.cos(s.yaw) * out * 3, 0.5, -Math.sin(s.yaw) * out * 3), color: 0xb8b4ac, size: 0.8, sizeEnd: 3.4, life: 2.2, drag: 1.8 });
        this.ctx.glow.emit({ pos: from, count: 6, speed: 5, spread: 0.3, color: 0xffb060, color2: 0xff4400, size: 0.5, life: 0.22, intensity: 4 });
      }
    }
    if (s.pos.distanceTo(this.ctx.camera.position) < 500) this.ctx.sfx.play('explosion', s.pos, 0.3);
  }

  private fly(dt: number): void {
    const cam = this.ctx.camera.position;
    let n = 0;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.t += dt;
      const k = b.t / b.dur;
      if (k >= 1) {
        this.balls.splice(i, 1);
        this.land(b);
        continue;
      }
      if (k < 0) continue;
      _v.lerpVectors(b.from, b.to, k);
      _v.y += Math.sin(k * Math.PI) * b.from.distanceTo(b.to) * 0.11;
      if (_v.distanceTo(cam) < 700) this.shot.setMatrixAt(n++, _m.makeTranslation(_v.x, _v.y, _v.z));
    }
    this.shot.count = n;
    if (n) this.shot.instanceMatrix.needsUpdate = true;
  }

  private land(b: Ball): void {
    const { ctx } = this;
    const near = b.to.distanceTo(ctx.camera.position) < 700;
    if (b.hit?.afloat) {
      b.hit.hull -= b.power;
      if (near) {
        ctx.glow.emit({ pos: b.to, count: 16, speed: 7, color: 0xffa050, color2: 0x551100, size: 0.4, life: 0.6, intensity: 3, gravity: 9 });
        ctx.smoke.emit({ pos: b.to, count: 6, speed: 1.5, spread: 1, color: 0x3a3230, size: 1.2, sizeEnd: 4, life: 2.4, drag: 1 });
      }
      if (b.hit.hull <= 0) this.sink(b.hit, b.by);
    } else if (near) {
      const wet = b.to.y <= SEA + 0.5;
      ctx.smoke.emit({ pos: b.to, count: wet ? 12 : 9, speed: wet ? 2 : 4, spread: 0.6, vel: _v.set(0, wet ? 8 : 3, 0), color: wet ? 0xcfe0ee : 0x6e6458, size: 0.7, sizeEnd: 2, life: 1.1, gravity: 11 });
      if (!wet) ctx.glow.emit({ pos: b.to, count: 14, speed: 7, color: 0xff9040, color2: 0x551100, size: 0.5, life: 0.6, intensity: 3, gravity: 9 });
    }
  }

  private sink(s: Ship, by: Ship | null): void {
    if (!s.afloat) return;
    const { ctx } = this;
    const { sim } = ctx;
    s.hull = 0;
    this.letGo(s);
    s.set('sunk');
    if (s.pirate) this.sunk++;
    ctx.fx.sphere(_v.copy(s.pos).setY(SEA + 4), 0xffa040, 9, 0.6);
    ctx.glow.emit({ pos: _v, count: 70, speed: 13, spread: 4, color: 0xffa040, color2: 0x661100, size: 0.8, life: 1.5, intensity: 3.5, gravity: 7 });
    ctx.fx.lights.flash(_v, 0xff9040, 400, 90, 0.8);
    if (_v.distanceTo(ctx.camera.position) < 700) ctx.sfx.play('explosion', _v, 0.7);
    // The victor takes the cargo.
    if (by && s.plunder) by.plunder += s.plunder;
    s.plunder = 0;
    const who = `the ${s.pirate ? 'pirate ship ' : ''}${s.name}${s.navy ? ` of the ${s.navy.name}` : ''}`;
    sim.event(s.pirate ? 'victory' : 'pirate', by ? `The ${by.name} sent ${who} to the bottom` : `T${who.slice(1)} went down`, by?.navy?.css ?? '#ff8a5a', null);
    sim.ping(s.pos, 12, null, null, { dist: 80, height: 24, caption: `T${who.slice(1)} goes down` });
    if (by?.navy && s.navy) sim.society.factions.provoke(by.navy, s.navy, 0.1);
  }

  // ------------------------------------------------------------------ the record

  save(): PiratesSave {
    return {
      hoard: Math.round(this.hoard),
      taken: Math.round(this.taken),
      sunk: this.sunk,
      ships: this.ships.filter((s) => s.pirate).map((s) => ({ name: s.name, captain: s.captain, plunder: Math.round(s.plunder) })),
    };
  }

  dispose(): void {
    for (const s of this.ships) s.group.removeFromParent();
    this.shot.removeFromParent();
  }
}
