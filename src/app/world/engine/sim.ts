import * as THREE from 'three';
import type { Ctx, EventKind, RealmView, SimEvent } from './ctx';
import type { Actor } from './actor';
import { Realm, type RealmDef } from './realm';
import { Person } from './people';
import { Hollow, type HollowKind } from './hollow';
import { DISCIPLINES, disciplineById } from './powers';
import { WORLD, type UniverseSave } from './save';
import { Minion, type MinionOpts } from './minions';
import { Brains } from './brain';
import { Minds } from './minds';
import { DayNight } from './daynight';
import { attitude } from './races';
import { Land, SEA } from './land';
import { Society, type Pack, type SocietySave } from './society';

interface Rift {
  realm: Realm;
  pos: THREE.Vector3;
  t: number;
  toSpawn: HollowKind[];
  spawnT: number;
  pack: Pack;
  spawned: Hollow[];
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  closing: number;
  announcedSafe: boolean;
  log: RiftLog;
}

export interface RiftLog {
  realm: string;
  opened: number;
  /** Sim time when the last of its Hollow fell (null while still active). */
  cleared: number | null;
  spawned: number;
  brutes: number;
}

/** Evens out sparring: share of spar damage by discipline, set with tools/duels.mjs for the networks of generation 564 (measure again after training). */
const SPAR_EDGE: Record<string, number> = { wildcaller: 1.03, phantom: 1.04, psychic: 1.02, elemental: 1.03, arcane: 1.04, engineer: 1.03 };

/** Counters for the balance tool (read via window.__aether.sim.stats). */
export interface SimStats {
  hollowKills: Record<string, number>;
  damage: Record<string, number>;
  casts: Record<string, number>;
  ultimates: Record<string, number>;
  spars: Record<string, { wins: number; losses: number }>;
  deaths: Record<string, Record<string, number>>;
  rifts: RiftLog[];
}

export interface Hotspot {
  pos: THREE.Vector3;
  weight: number;
  actor: Actor | null;
  realm: Realm | null;
  /** How to film it, when it is too big for an ordinary shot. */
  view?: HotView;
}

export interface HotView {
  dist: number;
  height: number;
  caption: string;
}

const RIFT_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
const RIFT_FRAG = /* glsl */ `
  uniform float uTime; uniform float uOpen; varying vec2 vUv;
  float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
  void main(){
    float y = vUv.y;
    float w = (0.06 + 0.22 * sin(y * 3.14159)) * uOpen;
    float jag = (h(floor(y * 24.0 + uTime * 3.0)) - 0.5) * 0.08 * uOpen;
    float d = abs(vUv.x - 0.5 - jag);
    float core = smoothstep(w, w * 0.2, d);
    float glow = smoothstep(w * 3.5, 0.0, d) * 0.6;
    float scan = 0.7 + 0.3 * sin(y * 80.0 - uTime * 12.0);
    vec3 col = mix(vec3(1.0, 0.12, 0.25), vec3(1.0, 0.85, 0.9), core) * (core * 3.0 + glow * scan * 1.6);
    float a = clamp(core + glow, 0.0, 1.0) * smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.9, y);
    gl_FragColor = vec4(col, a);
  }`;

export const riftMat = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
    vertexShader: RIFT_VERT,
    fragmentShader: RIFT_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

const _v = new THREE.Vector3();

export class Simulation {
  readonly realms: Realm[] = [];
  nexus!: Realm;
  /** The seas, mountains, rivers and roads between the realms. */
  land!: Land;
  readonly people: Person[] = [];
  readonly hollow: Hollow[] = [];
  /** Summoned creatures and illusions fighting for people. */
  readonly minions: Minion[] = [];
  readonly actors: Actor[] = [];
  readonly events: SimEvent[] = [];
  readonly hotspots: Hotspot[] = [];
  readonly rifts: Rift[] = [];
  riftsOpened = 0;
  defeated = 0;
  time = 0;
  /** Learned combat tactics, one network per discipline (loaded by world.ts). */
  readonly brains = new Brains();
  /** What the fighters go on learning from real fights (absent while training). */
  minds: Minds | null = null;
  /** The universe's day: sun, moon, and what people do in the dark. */
  readonly day = new DayNight();
  readonly stats: SimStats = { hollowKills: {}, damage: {}, casts: {}, ultimates: {}, spars: {}, deaths: {}, rifts: [] };
  private nextEvent = 1;
  private riftTimer = 7;
  private lastCitizenEvent = -99;
  private ctx!: Ctx;
  /** Tribes, resources, warbands and Hollow packs. */
  society!: Society;

  // ------------------------------------------------------------ setup

  buildRealms(ctx: Ctx): void {
    this.ctx = ctx;
    // How far out the two rings of realms stand, and where they stood when they were floating islands.
    const [ring, farRing] = [900, 1750];
    const [wasRing, wasFar] = [430, 800];
    const themed: [RealmDef['id'], string, string, number, string, string, number, number, number][] = [
      ['ember', 'Ember Wastes', 'Realm of Elemental Fury', 0xff7a2f, '#ff8a3d', 'elemental', 48, 112, 35],
      ['mind', 'Mindscape Spires', 'Realm of the Psychic', 0xff4fd8, '#ff6fe0', 'psychic', 26, 100, -45],
      ['arcane', 'Starweave Grove', 'Realm of the Arcane', 0x6aa8ff, '#7fb4ff', 'arcane', 16, 118, 60],
      ['forge', 'Iron Foundry', 'Realm of the Engineers', 0xffb13b, '#ffbe55', 'engineer', 22, 108, -20],
      ['umbra', 'Umbral Reach', 'Realm of the Void', 0xa64dff, '#b36bff', 'void', 30, 96, 18],
    ];
    this.nexus = new Realm({
      id: 'nexus', name: 'The Nexus', subtitle: 'Heart of the Universe', color: 0x4fd8ff, css: '#6fe2ff',
      center: new THREE.Vector3(0, 0, 0), was: new THREE.Vector3(0, 0, 0), radius: 112, discipline: null, seed: 11,
    });
    this.realms.push(this.nexus);
    themed.forEach(([id, name, subtitle, color, css, disc, y, radius, wasY], i) => {
      const a = (i / themed.length) * Math.PI * 2 - Math.PI / 2;
      this.realms.push(new Realm({
        id, name, subtitle, color, css, discipline: disc, radius, seed: 100 + i * 37,
        center: new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring),
        was: new THREE.Vector3(Math.cos(a) * wasRing, wasY, Math.sin(a) * wasRing),
      }));
    });
    // The outer ring: five more realms, each sitting between two inner ones.
    const far: [RealmDef['id'], string, string, number, string, string, number, number, number][] = [
      ['citadel', 'Aegis Citadel', 'Realm of the Bulwark', 0xffd86a, '#ffdf80', 'bastion', 44, 110, 70],
      ['mirage', 'Mirage Expanse', 'Realm of Illusions', 0x33ffd1, '#5dffd9', 'phantom', 12, 104, -30],
      ['circuit', 'Velocity Circuit', 'Realm of Speed', 0xd4ff3a, '#dcff5a', 'tempo', 8, 108, 30],
      ['shatter', 'Shatterpeak', 'Realm of Resonance', 0xdfe8ff, '#eef3ff', 'seismic', 120, 112, -60],
      ['wild', 'Wildheart Vale', 'Realm of Summoners', 0x4dff7a, '#6bff8f', 'wildcaller', 26, 116, 10],
    ];
    far.forEach(([id, name, subtitle, color, css, disc, y, radius, wasY], i) => {
      const a = ((i + 0.5) / far.length) * Math.PI * 2 - Math.PI / 2;
      this.realms.push(new Realm({
        id, name, subtitle, color, css, discipline: disc, radius, seed: 400 + i * 53,
        center: new THREE.Vector3(Math.cos(a) * farRing, y, Math.sin(a) * farRing),
        was: new THREE.Vector3(Math.cos(a) * wasFar, wasY, Math.sin(a) * wasFar),
      }));
    });
    // Gates: inner realms link to the Nexus and their ring neighbours; each outer realm
    // links to the two inner realms beside it.
    const pairs: [Realm, Realm][] = [];
    const inner = this.realms.slice(1, 1 + themed.length);
    const outer = this.realms.slice(1 + themed.length);
    for (let i = 0; i < inner.length; i++) {
      pairs.push([inner[i], this.nexus]);
      pairs.push([inner[i], inner[(i + 1) % inner.length]]);
    }
    for (let i = 0; i < outer.length; i++) {
      pairs.push([outer[i], inner[i]]);
      pairs.push([outer[i], inner[(i + 1) % inner.length]]);
    }
    for (const [a, b] of pairs) {
      a.addGate(b);
      b.addGate(a);
    }
    for (const r of this.realms) r.build(ctx.scene);
    // The land that joins them, and a road or sea lane for every pair of gates.
    this.land = new Land(this.realms.map((r) => ({
      id: r.def.id, x: r.center.x, z: r.center.z, y: r.center.y, R: r.radius,
      rim: (x, z) => r.ground(x, z),
      gates: r.gates.map((g) => ({ to: g.dest.def.id, x: g.pos.x, z: g.pos.z, dx: g.dir.x, dz: g.dir.z })),
    })));
    for (const r of this.realms) r.outside = (x, z) => this.land.height(x, z);
    for (const route of this.land.routes) ctx.universe.connect(this.realmById(route.a)!, this.realmById(route.b)!, route);
    this.society = new Society(ctx, this);
  }

  populate(ctx: Ctx): void {
    for (const r of this.realms) {
      const disc = r.def.discipline ? disciplineById(r.def.discipline) : null;
      if (disc) {
        const m = new Person(ctx, 'mentor', r, disc);
        m.teleport(this.ground(r, r.shrine));
        this.add(m);
        for (let i = 0; i < 6; i++) this.spawnPerson(ctx, 'wielder', r, disc);
        for (let i = 0; i < 12; i++) this.spawnPerson(ctx, 'citizen', r, null);
      } else {
        for (let i = 0; i < DISCIPLINES.length; i++) this.spawnPerson(ctx, 'wielder', r, DISCIPLINES[i]);
        for (let i = 0; i < 30; i++) this.spawnPerson(ctx, 'citizen', r, null);
      }
      // Some residents work: a merchant at every stall, two guards at a castle's gates.
      const locals = this.people.filter((p) => p.kind === 'citizen' && p.home === r);
      const jobs = [...r.spotsOf('vendor'), ...r.spotsOf('post').slice(0, 2)];
      jobs.forEach((s, i) => locals[i]?.setJob(s));
    }
    this.event('life', 'The universe awakens. Observers welcome.', '#6fe2ff', this.nexus);
  }

  /** A newcomer joins a realm's tribe, arriving through one of its gates. */
  spawnCitizen(r: Realm): Person {
    const p = this.spawnPerson(this.ctx, 'citizen', r, null);
    if (r.gates.length) {
      const g = r.gates[Math.floor(Math.random() * r.gates.length)];
      const at = g.pos.clone().addScaledVector(g.dir, -4);
      at.y = r.height(at.x, at.z);
      p.teleport(at);
    }
    return p;
  }

  /** A Hollow appears (from a rift or a nest), optionally as part of a pack. */
  spawnHollow(kind: HollowKind, realm: Realm, pos: THREE.Vector3, pack: Pack | null): Hollow {
    const h = new Hollow(this.ctx, kind, realm, pos);
    h.yaw = Math.random() * Math.PI * 2;
    h.pack = pack;
    if (pack) pack.members.push(h);
    this.add(h);
    this.ctx.glow.emit({ pos: pos.clone().setY(pos.y + 1.5), count: 30, speed: 4, color: 0xff2a4a, color2: 0x220008, size: 0.4, life: 0.6, intensity: 3 });
    return h;
  }

  private spawnPerson(ctx: Ctx, kind: 'wielder' | 'citizen', r: Realm, disc: (typeof DISCIPLINES)[number] | null): Person {
    const p = new Person(ctx, kind, r, disc);
    p.teleport(r.randomPoint(14));
    p.yaw = Math.random() * Math.PI * 2;
    this.add(p);
    return p;
  }

  add(a: Person | Hollow): void {
    if (a instanceof Person) {
      this.people.push(a);
      if (a.discipline) a.brainSlot = Simulation.brainSlotOf(a.discipline.id);
    } else this.hollow.push(a);
    this.actors.push(a);
  }

  private ground(r: Realm, p: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(p.x, r.height(p.x, p.z), p.z);
  }

  // ------------------------------------------------------------ queries

  realmAt(p: THREE.Vector3): Realm | null {
    for (const r of this.realms) {
      if (r.distToCenter(p) < r.radius && Math.abs(p.y - r.center.y) < 160) return r;
    }
    return null;
  }

  /** Height of whatever is under a point anywhere in the world: a realm, open land or water. */
  heightAt(x: number, z: number): number {
    for (const r of this.realms) {
      if ((x - r.center.x) ** 2 + (z - r.center.z) ** 2 < r.radius * r.radius) return r.height(x, z);
    }
    return this.land.surface(x, z);
  }

  realmById(id: string): Realm | undefined {
    return this.realms.find((r) => r.def.id === id);
  }

  private hops: Map<Realm, Map<Realm, Realm>> | null = null;

  /** The neighbouring realm to travel to next on the shortest gate path from `from` to `to`. */
  nextHop(from: Realm, to: Realm): Realm | null {
    if (from === to) return null;
    if (!this.hops) {
      this.hops = new Map();
      for (const src of this.realms) {
        const first = new Map<Realm, Realm>();
        const queue: Realm[] = [];
        for (const g of src.gates) {
          if (!first.has(g.dest)) {
            first.set(g.dest, g.dest);
            queue.push(g.dest);
          }
        }
        while (queue.length) {
          const r = queue.shift()!;
          for (const g of r.gates) {
            if (g.dest === src || first.has(g.dest)) continue;
            first.set(g.dest, first.get(r)!);
            queue.push(g.dest);
          }
        }
        this.hops.set(src, first);
      }
    }
    return this.hops.get(from)?.get(to) ?? null;
  }

  // ------------------------------------------------------------ minions

  summonMinion(ctx: Ctx, o: MinionOpts, at: THREE.Vector3): Minion {
    const m = new Minion(ctx, o, at);
    this.minions.push(m);
    this.actors.push(m);
    return m;
  }

  hostilesNear(src: Actor, pos: THREE.Vector3, r: number): Actor[] {
    const out: Actor[] = [];
    for (const a of this.actors) {
      if (!src.hostileTo(a)) continue;
      const rr = r + a.radius;
      if (a.center.distanceToSquared(pos) < rr * rr) out.push(a);
    }
    return out;
  }

  nearestHostile(src: Actor, pos: THREE.Vector3, r: number, exclude?: Set<Actor>): Actor | null {
    let best: Actor | null = null;
    let bd = r * r;
    for (const a of this.actors) {
      if (exclude?.has(a) || !src.hostileTo(a)) continue;
      const d = a.center.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  /**
   * Like nearestHostile, but only the other team: summons and turrets never join a spar,
   * which is a personal contest between two wielders.
   */
  nearestEnemy(src: Actor, pos: THREE.Vector3, r: number): Actor | null {
    let best: Actor | null = null;
    let bd = r * r;
    for (const a of this.actors) {
      if (a.team === src.team || !src.hostileTo(a)) continue;
      const d = a.center.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ combat

  hurt(target: Actor, amount: number, src: Actor | null, o: { color?: string; knock?: THREE.Vector3; silent?: boolean } = {}): void {
    if (!target.alive || target.hidden || amount <= 0) return;
    const duel = !!src && src.duelWith === target && target.duelWith === src;
    if (src && src !== target && src.team === target.team && !duel) {
      // Friendly (e.g. lingering burn from a finished spar): ignore.
      if (target.burn > 0) target.burn = 0;
      return;
    }
    if (target.invuln > 0) return;
    // ±15% per hit, so fights aren't decided by exact hit-count breakpoints.
    amount *= 0.85 + Math.random() * 0.3;
    if (duel) amount *= 0.45 * (SPAR_EDGE[(src as Person).discipline?.id ?? ''] ?? 1);
    // Forged arms: a tribe's wielders hit the Hollow harder and take less from them.
    if (!duel && this.society) {
      if (src instanceof Person && target instanceof Hollow) amount *= 1 + 0.08 * this.society.tribeOf(src.home).arms;
      else if (src instanceof Hollow && target instanceof Person && target.isWielder) amount *= 1 - 0.05 * this.society.tribeOf(target.home).arms;
      // The Hollow drink a little of every wound they deal: essence toward a nest.
      if (src instanceof Hollow && src.pack && target instanceof Person) src.pack.essence += amount * 0.035;
    }
    if (target.armor > 0) amount *= 1 - Math.min(0.9, target.armor);
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, amount);
      target.shield -= absorbed;
      amount -= absorbed;
      if (absorbed > 0 && Math.random() < 0.5) {
        this.ctx.glow.emit({ pos: target.center, count: 6, spread: 1, speed: 2, color: 0xaed0ff, size: 0.3, life: 0.3, intensity: 3 });
      }
    }
    if (src) target.lastHurtBy = src;
    target.hurtT = 0;
    target.flash = 0.15;
    target.showHp();
    if (o.knock) {
      // Spars are controlled bouts: much less knockback, so melee fighters are not
      // bounced out of reach by every hit.
      const k = (target.radius > 1 ? 0.3 : 1) * (duel ? 0.35 : 1);
      target.vel.addScaledVector(o.knock, k);
      if (o.knock.y * k > 3 && !target.held) {
        target.airborne = true;
        target.vel.y = Math.max(target.vel.y, o.knock.y * k);
      }
    }
    if (amount <= 0) return;
    if (src instanceof Person && src.discipline && !duel) {
      const d = this.stats.damage;
      d[src.discipline.id] = (d[src.discipline.id] ?? 0) + Math.min(amount, target.hp);
    }
    target.hp -= amount;
    if (!o.silent && amount >= 1 && target.center.distanceTo(this.ctx.camera.position) < 70) {
      _v.copy(target.center);
      _v.y += target.height * 0.6;
      this.ctx.labels.number(_v, String(Math.round(amount)), o.color ?? '#ffffff', amount >= 40);
    }
    if (duel && target.hp < target.maxHp * 0.32) {
      target.hp = target.maxHp * 0.32;
      this.endDuel(src as Person, target as Person, src as Person);
      return;
    }
    if (target.hp <= 0) this.kill(target, src);
  }

  kill(target: Actor, src: Actor | null, quiet = false, cause?: 'void' | 'starved'): void {
    if (!target.alive) return;
    target.hp = 0;
    if (src && src !== target && src.team !== target.team) src.kills++;
    const st = this.stats;
    if (target instanceof Person) {
      const why = cause ?? (src instanceof Hollow ? 'hollow' : src instanceof Person ? 'person' : 'other');
      const row = (st.deaths[target.kind] ??= {});
      row[why] = (row[why] ?? 0) + 1;
      if (src && src !== target && !cause) this.minds?.died(target.brainSlot);
      // The Hollow feed on those they fell: essence toward a nest.
      if (src instanceof Hollow && src.pack) src.pack.essence += target.kind === 'citizen' ? 6 : 10;
    } else if (target instanceof Hollow) {
      const key = src instanceof Person && src.discipline ? src.discipline.id : 'other';
      st.hollowKills[key] = (st.hollowKills[key] ?? 0) + 1;
      if (src instanceof Person) this.minds?.felled(src.brainSlot);
    }
    if (target instanceof Person) {
      target.die(this.ctx);
      if (quiet) return;
      if (target.kind !== 'citizen') {
        const by = src && src !== target ? (src instanceof Person ? ` by ${src.name}` : ` by a ${src.name}`) : '';
        this.event('fall', `${target.name} was derezzed${by}`, '#ff5a6e', target.realm);
        this.ping(target.center, 5, null, target.realm);
      } else if (this.time - this.lastCitizenEvent > 8) {
        this.lastCitizenEvent = this.time;
        this.event('fall', `Citizen ${target.name} was derezzed in ${target.realm.def.name}`, '#ff8a9a', target.realm);
      }
    } else if (target instanceof Minion) {
      target.die(this.ctx);
    } else if (target instanceof Hollow) {
      target.die(this.ctx);
      this.defeated++;
      if (target.kind === 'nest') this.society.onNestRazed(target, src);
      if (src instanceof Person) {
        src.refreshTitle();
        if (target.kind === 'brute') this.event('combat', `${src.name} felled a Hollow Brute`, src.css, target.realm);
      }
      this.ping(target.center, target.kind === 'brute' ? 6 : 1.5, null, target.realm);
    }
  }

  /** Thrown into deep water: nobody swims back from that. */
  lostAtSea(a: Actor): void {
    if (!a.alive) return;
    const by = a.lastHurtBy;
    if (a instanceof Person) {
      const who = by instanceof Person ? ` by ${by.name}` : by ? ` by a ${by.name}` : '';
      this.event('fall', `${a.name} was swept out to sea${who}`, '#ff5a6e', a.realm);
      this.ping(a.center, 5, null, a.realm);
    } else if (by instanceof Person) {
      this.event('combat', `${by.name} hurled a ${a.name} into the sea`, by.css, a.realm);
    }
    this.ctx.smoke.emit({ pos: a.pos.clone().setY(SEA), count: 24, speed: 4, spread: 0.6, vel: new THREE.Vector3(0, 5, 0), color: 0xcfe0ee, size: 0.5, sizeEnd: 1.4, life: 0.9, gravity: 12 });
    this.kill(a, by, a instanceof Person, 'void');
  }

  activeDuels(): number {
    let n = 0;
    for (const p of this.people) if (p.duelWith && p.alive) n++;
    return n / 2;
  }

  startDuel(a: Person, b: Person, raid = false): void {
    a.beginSpar(b, this.time, raid);
    b.beginSpar(a, this.time, raid);
    if (raid) {
      this.event('combat', `${a.name} stood against raider ${b.name}`, a.css, a.realm);
      this.ping(a.pos.clone().lerp(b.pos, 0.5), 7, a, a.realm);
      return;
    }
    const feud = attitude(a.race.id, b.race.id) < 0;
    this.event(
      'duel',
      feud
        ? `Old feud: ${a.name} the ${a.race.name} challenged ${b.name} the ${b.race.name}`
        : `${a.name} challenged ${b.name} to a spar`,
      a.css,
      a.realm,
    );
    this.ping(a.pos.clone().lerp(b.pos, 0.5), 7, a, a.realm);
  }

  endDuel(a: Person, b: Person, winner: Person | null): void {
    if (a.duelWith !== b && b.duelWith !== a) return;
    const raid = a.raidDuel || b.raidDuel;
    a.endSpar();
    b.endSpar();
    if (!winner) return;
    const loser = winner === a ? b : a;
    if (raid) {
      loser.burn = 0;
      this.society.onRaidDuel(winner, loser);
      this.ping(winner.center, 4, winner, winner.realm);
      return;
    }
    const sp = this.stats.spars;
    if (winner.discipline && loser.discipline) {
      (sp[winner.discipline.id] ??= { wins: 0, losses: 0 }).wins++;
      (sp[loser.discipline.id] ??= { wins: 0, losses: 0 }).losses++;
      this.minds?.spar(winner.brainSlot, loser.brainSlot);
    }
    winner.wins++;
    winner.refreshTitle();
    loser.burn = 0;
    this.event('duel', `${winner.name} bested ${loser.name} in a spar`, winner.css, winner.realm);
    this.ping(winner.center, 4, winner, winner.realm);
  }

  // ------------------------------------------------------------ events & interest

  event(kind: EventKind, text: string, color: string, realm: Realm | null): void {
    this.events.unshift({ id: this.nextEvent++, time: this.time, kind, text, color, realm: realm?.def.name ?? '' });
    if (this.events.length > 50) this.events.length = 50;
  }

  ping(pos: THREE.Vector3, weight: number, actor: Actor | null = null, realm: Realm | null = null, view?: HotView): void {
    for (const h of this.hotspots) {
      if (h.pos.distanceToSquared(pos) < 400) {
        h.weight = Math.min(40, h.weight + weight);
        h.pos.lerp(pos, 0.3);
        if (actor) h.actor = actor;
        if (view) h.view = view;
        return;
      }
    }
    this.hotspots.push({ pos: pos.clone(), weight, actor, realm: realm ?? actor?.realm ?? this.realmAt(pos), view });
  }

  // ------------------------------------------------------------ rifts

  private openRift(): void {
    const ctx = this.ctx;
    // Prefer realms without an active rift; the Nexus is hit less often.
    const choices = this.realms.filter((r) => !this.rifts.some((x) => x.realm === r));
    if (!choices.length) return;
    const weights = choices.map((r) => (r === this.nexus ? 0.5 : 1));
    let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
    let realm = choices[0];
    for (let i = 0; i < choices.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        realm = choices[i];
        break;
      }
    }
    const pos = realm.randomPoint(realm === this.nexus ? 50 : 22);
    if (realm === this.nexus && realm.distToCenter(pos) < 20) pos.add(new THREE.Vector3(25, 0, 0));
    pos.y = realm.height(pos.x, pos.z);
    const big = this.riftsOpened > 1 && Math.random() < 0.55;
    const toSpawn: HollowKind[] = [];
    const n = 7 + Math.floor(Math.random() * 5) + Math.min(7, Math.floor(this.riftsOpened / 2));
    for (let i = 0; i < n; i++) toSpawn.push(Math.random() < 0.45 ? 'wisp' : 'sentinel');
    if (big) toSpawn.splice(2, 0, 'brute');
    if (big && Math.random() < 0.3) toSpawn.push('brute');

    const mat = riftMat();
    const group = new THREE.Group();
    const tear = new THREE.Mesh(new THREE.PlaneGeometry(9, 16), mat);
    tear.position.y = 8;
    group.add(tear);
    const ring = new THREE.Mesh(new THREE.RingGeometry(5, 5.4, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a4a).multiplyScalar(2), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = 0.15;
    group.add(ring);
    group.position.copy(pos);
    ctx.scene.add(group);
    const log: RiftLog = { realm: realm.def.id, opened: this.time, cleared: null, spawned: toSpawn.length, brutes: toSpawn.filter((k) => k === 'brute').length };
    this.stats.rifts.push(log);
    const pack = this.society.newPack(realm, pos);
    const rift: Rift = { realm, pos, t: 0, toSpawn, spawnT: 2, spawned: [], group, mat, closing: 0, announcedSafe: false, log, pack };
    this.rifts.push(rift);
    // Tracked here (not by comparing counts) so a rift that opens in the same frame
    // another one closes is still announced and logged when it is cleared.
    this.riftHistory.push(rift);
    this.riftsOpened++;
    this.event('rift', `A rift tore open in ${realm.def.name}${big ? ' — something large stirs' : ''}`, '#ff4a64', realm);
    this.ping(pos.clone().setY(pos.y + 4), 12, null, realm);
    ctx.sfx.play('dark', pos, 0.8);

    // Call for help: wielders elsewhere answer the rift.
    const helpers = this.people
      .filter((p) => p.kind === 'wielder' && p.alive && p.realm !== realm && !p.inTransit && p.state !== 'fight')
      .sort(() => Math.random() - 0.5)
      .slice(0, big ? 4 : 2);
    for (const h of helpers) h.summonTo(ctx, realm, 'Answering the rift');
    this.society.onRift(realm);
  }

  private updateRifts(dt: number): void {
    const ctx = this.ctx;
    // The dark is when the Hollow come through.
    this.riftTimer -= dt * (this.day.isNight ? 1.7 : 1);
    const alive = this.hollow.filter((h) => h.alive && h.kind !== 'nest').length;
    if (this.riftTimer <= 0) {
      this.riftTimer = 22 + Math.random() * 18;
      if (alive < 48 && this.rifts.length < 4) this.openRift();
    }
    for (let i = this.rifts.length - 1; i >= 0; i--) {
      const r = this.rifts[i];
      r.t += dt;
      r.mat.uniforms['uTime'].value = r.t;
      const open = r.closing > 0 ? Math.max(0, 1 - r.closing / 1.5) : Math.min(1, r.t / 1.5);
      r.mat.uniforms['uOpen'].value = open;
      // Face the camera around Y.
      r.group.rotation.y = Math.atan2(ctx.camera.position.x - r.pos.x, ctx.camera.position.z - r.pos.z);
      if (Math.random() < dt * 20 * open) {
        const a = Math.random() * Math.PI * 2;
        ctx.glow.emit({ pos: r.pos.clone().add(new THREE.Vector3(Math.cos(a) * 4, Math.random() * 12, Math.sin(a) * 4)), count: 1, speed: 0.5, vel: new THREE.Vector3(-Math.cos(a) * 2, 0.5, -Math.sin(a) * 2), color: 0xff2a4a, color2: 0x220008, size: 0.4, life: 1, intensity: 3, drag: 0 });
      }
      if (r.closing > 0) {
        r.closing += dt;
        if (r.closing > 1.6) {
          ctx.scene.remove(r.group);
          r.group.traverse((o) => {
            (o as THREE.Mesh).geometry?.dispose();
            ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose();
          });
          r.mat.dispose();
          this.rifts.splice(i, 1);
        }
        continue;
      }
      if (r.toSpawn.length) {
        r.spawnT -= dt;
        if (r.spawnT <= 0) {
          r.spawnT = 1.4 + Math.random() * 1.2;
          const kind = r.toSpawn.shift()!;
          const p = r.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5));
          p.y = r.realm.height(p.x, p.z);
          const h = this.spawnHollow(kind, r.realm, p, r.pack);
          r.spawned.push(h);
          r.pack.spawning = r.toSpawn.length > 0;
          if (kind === 'brute') this.ping(p, 6, h, r.realm);
        }
      } else if (r.t > 4 && r.closing === 0) {
        r.closing = 0.001;
        r.pack.spawning = false;
      }
    }
    // Announce realms cleared of their rift's spawn.
    for (const r of this.riftHistory) {
      if (r.announcedSafe || r.toSpawn.length || r.spawned.some((h) => h.alive)) continue;
      r.announcedSafe = true;
      r.log.cleared = this.time;
      let best: Person | null = null;
      for (const p of this.people) if (p.realm === r.realm && p.isWielder && p.alive && (!best || p.kills > best.kills)) best = p;
      this.event('victory', `${r.realm.def.name} is safe again${best ? ` — ${best.name} led the defence` : ''}`, '#7dffb0', r.realm);
    }
    this.riftHistory = this.riftHistory.filter((r) => !r.announcedSafe);
  }

  private riftHistory: Rift[] = [];
  private timers: { at: number; fn: () => void }[] = [];

  /** Schedule fn after `sec` seconds of simulation time. */
  later(sec: number, fn: () => void): void {
    this.timers.push({ at: this.time + sec, fn });
  }

  private runTimers(): void {
    if (!this.timers.length) return;
    const due = this.timers.filter((t) => t.at <= this.time);
    if (!due.length) return;
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) t.fn();
  }

  // ------------------------------------------------------------ update

  /** Network slot of a discipline: its index in DISCIPLINES. */
  static brainSlotOf(id: string): number {
    return DISCIPLINES.findIndex((d) => d.id === id);
  }

  /** From now on the fighters learn from what happens to them. Call before restoring a save. */
  startLearning(): void {
    const members = DISCIPLINES.map((d) => this.people.filter((p) => p.kind === 'wielder' && p.discipline === d));
    this.minds = new Minds(this.brains, DISCIPLINES.map((d) => d.id), members);
    this.minds.onLesson = (id) => {
      const d = disciplineById(id);
      if (d) this.event('life', `The ${d.name} wielders learned from their fights`, d.css, null);
    };
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    this.day.update(this.time);
    this.brains.update(dt);
    this.runTimers();
    this.updateRifts(dt);

    for (const p of this.people) p.update(ctx, dt);
    this.society.update(dt);
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      m.update(ctx, dt);
      if (!m.alive) {
        m.die(ctx);
        this.minions.splice(i, 1);
        this.actors.splice(this.actors.indexOf(m), 1);
      }
    }
    for (let i = this.hollow.length - 1; i >= 0; i--) {
      const h = this.hollow[i];
      h.update(ctx, dt);
      if (!h.alive && h.gone > 2) {
        h.dispose(ctx);
        this.hollow.splice(i, 1);
        this.actors.splice(this.actors.indexOf(h), 1);
        // Let go of the body: nobody should keep pointing at it.
        for (const p of this.people) {
          if (p.target === h) p.target = null;
          if (p.lastHurtBy === h) p.lastHurtBy = null;
        }
      }
    }
    this.separate();
    for (let i = this.hotspots.length - 1; i >= 0; i--) {
      const h = this.hotspots[i];
      h.weight *= Math.exp(-dt * 0.35);
      if (h.actor && h.actor.alive && !h.actor.hidden) h.pos.lerp(h.actor.center, Math.min(1, dt * 2));
      if (h.weight < 0.3) this.hotspots.splice(i, 1);
    }
  }

  /** Cheap pairwise push-apart so crowds don't overlap. */
  private separate(): void {
    const list = this.actors;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (!a.alive || a.hidden || a.airborne || a.held) continue;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (!b.alive || b.hidden || b.airborne || b.held || b.realm !== a.realm) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const wa = b.radius / min;
        const wb = a.radius / min;
        a.pos.x -= (dx / d) * push * wa * 2;
        a.pos.z -= (dz / d) * push * wa * 2;
        b.pos.x += (dx / d) * push * wb * 2;
        b.pos.z += (dz / d) * push * wb * 2;
      }
    }
    // Nobody stands inside walls, houses or rocks (crowd pushing included).
    for (const a of list) {
      if (!a.alive || a.hidden || a.airborne || a.held) continue;
      a.realm.obstacles.pushOut(a.pos, a.radius);
    }
  }

  // ------------------------------------------------------------ persistence

  serialize(): UniverseSave {
    return {
      version: 1,
      world: WORLD,
      savedAt: Date.now(),
      simTime: this.time,
      riftsOpened: this.riftsOpened,
      defeated: this.defeated,
      realms: this.realms.map((r) => ({ id: r.def.id, name: r.def.name, css: r.def.css })),
      people: this.people.map((p) => p.toSave()),
      events: this.events.map(({ time, kind, text, color, realm }) => ({ time, kind, text, color, realm })),
      ruins: Object.fromEntries(this.realms.map((r) => [r.def.id, r.structures.save()]).filter(([, list]) => list.length)),
      society: this.society.save(),
      minds: this.minds?.save(),
      wild: this.ctx.wild?.save(),
      pirates: this.ctx.pirates?.save(),
    };
  }

  /**
   * Continue a saved universe. People are matched in order within groups of the same
   * kind, discipline and home realm, so saves survive the population growing (new
   * realms or disciplines simply add new people). Returns how many were restored.
   */
  restore(save: UniverseSave): number {
    // Newcomers who settled in a tribe are part of the save too: bring them in first.
    const grown = (save.society as SocietySave | undefined)?.tribes ?? {};
    for (const r of this.realms) {
      const n = Math.max(0, Math.min(6, (grown[r.def.id]?.grown ?? 0) | 0));
      for (let i = 0; i < n; i++) this.spawnCitizen(r);
    }
    const key = (kind: string, disc: string | null, home: string) => `${kind}|${disc ?? ''}|${home}`;
    const pool = new Map<string, Person[]>();
    for (const p of this.people) {
      const k = key(p.kind, p.discipline?.id ?? null, p.home.def.id);
      const list = pool.get(k);
      if (list) list.push(p);
      else pool.set(k, [p]);
    }
    let restored = 0;
    for (const sp of save.people) {
      const p = pool.get(key(sp.kind, sp.disc, sp.home))?.shift();
      if (!p) continue;
      p.applySave(sp, this.realmById(sp.realm) ?? p.home);
      restored++;
    }
    this.time = save.simTime;
    for (const r of this.realms) {
      const ruins = save.ruins?.[r.def.id];
      if (Array.isArray(ruins)) r.structures.load(ruins);
    }
    this.society.load(save.society as SocietySave | undefined, (save.world ?? 1) < WORLD);
    this.minds?.load(save.minds);
    this.riftsOpened = save.riftsOpened;
    this.defeated = save.defeated;
    // Spar cooldowns were set relative to a sim clock that started at 0.
    for (const p of this.people) p.nextSpar += this.time;
    this.timers.forEach((t) => (t.at += this.time));
    this.events.length = 0;
    for (const e of save.events.slice(0, 49)) {
      this.events.push({ id: this.nextEvent++, time: e.time, kind: e.kind as EventKind, text: e.text, color: e.color, realm: e.realm });
    }
    this.event('life', 'The universe resumes. Welcome back, Observer.', '#6fe2ff', this.nexus);
    return restored;
  }

  // ------------------------------------------------------------ HUD

  realmViews(): RealmView[] {
    return this.realms.map((r) => {
      let wielders = 0, citizens = 0, hollow = 0;
      for (const p of this.people) {
        if (!p.alive || p.realm !== r || p.inTransit) continue;
        if (p.kind === 'citizen') citizens++;
        else wielders++;
      }
      for (const h of this.hollow) if (h.alive && h.realm === r) hollow++;
      const tv = this.society.view(r);
      return { id: r.def.id, name: r.def.name, subtitle: r.def.subtitle, color: r.def.css, wielders, citizens, hollow, underAttack: hollow > 0, tribe: tv.tribe, stores: tv.stores, status: tv.status, holder: tv.holder };
    });
  }
}
