/**
 * Rifts: tears the Hollow come through. One opens every half minute or so (more often after dark),
 * lets out a pack, and closes; the realm is safe again when the last of that pack has fallen.
 */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Hollow } from './hollow';
import { chooseSquad, type HollowKind, muster } from './squads';
import type { Pack } from './packs';
import type { Person } from '../people/people';
import type { Realm } from '../land/realm';
import type { Simulation } from '../sim';

export interface Rift {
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

const RIFT_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
/** A tear in the air: darkness with something moving in it, burning at the edges. It fades out well inside its sheet. */
const RIFT_FRAG = /* glsl */ `
  uniform float uTime; uniform float uOpen; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5); }
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main(){
    float y = vUv.y;
    float rough = (n(vec2(y * 7.0, uTime * 1.1)) - 0.5) * 0.13 + (n(vec2(y * 26.0 + uTime * 2.0, uTime * 2.3)) - 0.5) * 0.05;
    float side = vUv.x - 0.5 + (n(vec2(y * 3.0 - uTime * 0.4, 7.0)) - 0.5) * 0.12 * uOpen;
    float w = (0.17 * sin(y * 3.14159) + rough * sin(y * 3.14159)) * uOpen;
    float d = abs(side) - w;
    float ends = smoothstep(0.0, 0.07, y) * smoothstep(1.0, 0.9, y) * uOpen;
    float px = fwidth(d) + 0.004;
    float inside = smoothstep(px, -px, d);
    float edge = exp(-abs(d) * 38.0);
    float halo = exp(-max(d, 0.0) * 13.0) * smoothstep(0.5, 0.3, abs(vUv.x - 0.5));
    float deep = n(vec2(side * 12.0 + uTime * 0.5, y * 9.0 - uTime * 1.6)) * n(vec2(side * 22.0, y * 17.0 + uTime));
    vec3 col = vec3(1.0, 0.1, 0.22) * (halo * 0.42 * (1.0 - inside) + inside * deep * 0.9) + vec3(1.0, 0.42, 0.5) * edge * 1.5;
    // Light is added; the darkness within covers what is behind it.
    gl_FragColor = vec4(col * ends, inside * 0.88 * ends);
  }`;

export const riftMat = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
    vertexShader: RIFT_VERT,
    fragmentShader: RIFT_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

export class Rifts {
  /** Those open now. */
  readonly list: Rift[] = [];
  /** How many there have ever been. */
  opened = 0;
  /** Seconds to the next one. */
  timer = 7;
  /** Rifts whose Hollow are still about, open or not. */
  private history: Rift[] = [];

  constructor(private readonly sim: Simulation) {}

  private open(ctx: Ctx): void {
    // Prefer realms without an active rift; the Nexus is hit less often.
    const choices = this.sim.realms.filter((r) => !this.list.some((x) => x.realm === r));
    if (!choices.length) return;
    const weights = choices.map((r) => (r === this.sim.nexus ? 0.5 : 1));
    let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
    let realm = choices[0];
    for (let i = 0; i < choices.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        realm = choices[i];
        break;
      }
    }
    const pos = realm.randomPoint(realm === this.sim.nexus ? 50 : 22);
    if (realm === this.sim.nexus && realm.distToCenter(pos) < 20) pos.add(new THREE.Vector3(25, 0, 0));
    pos.y = realm.height(pos.x, pos.z);
    // They come as squads, each with its own way of fighting (squads.ts), and in greater strength as time goes on.
    const kind = chooseSquad(this.opened);
    const toSpawn = muster(kind, 10 + Math.random() * 7 + Math.min(11, this.opened * 0.75));
    const big = toSpawn.some((k) => k === 'brute' || k === 'tyrant');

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
    const log: RiftLog = { realm: realm.def.id, opened: this.sim.time, cleared: null, spawned: toSpawn.length, brutes: toSpawn.filter((k) => k === 'brute' || k === 'tyrant').length };
    this.sim.stats.rifts.push(log);
    const pack = this.sim.society.newPack(realm, pos);
    const rift: Rift = { realm, pos, t: 0, toSpawn, spawnT: 2, spawned: [], group, mat, closing: 0, announcedSafe: false, log, pack };
    this.list.push(rift);
    // Tracked here (not by comparing counts) so a rift that opens in the same frame
    // another one closes is still announced and logged when it is cleared.
    this.history.push(rift);
    this.opened++;
    this.sim.event('rift', `A rift tore open in ${realm.def.name}: ${kind.name} came through`, '#ff4a64', realm);
    this.sim.ping(pos.clone().setY(pos.y + 4), 12, null, realm);
    ctx.sfx.play('dark', pos, 0.8);

    // Call for help if the defence is thin. Most rifts are closed within a minute, so only those
    // near enough to arrive in time are any use, nearest and fittest first.
    const fit = (p: Person) => p.kind === 'wielder' && p.alive && !p.inTransit && !p.band && !p.venture && p.hp > p.maxHp * 0.6 && p.hunger < 0.8;
    const wanted = (big ? 6 : 4) - this.sim.people.filter((p) => p.isWielder && p.alive && p.realm === realm && !p.inTransit).length;
    if (wanted > 0) {
      const helpers = this.sim.people
        .filter((p) => fit(p) && p.realm !== realm && p.state !== 'fight' && !p.duelWith)
        .map((p) => ({ p, eta: p.timeTo(ctx, realm) }))
        .filter((h) => h.eta < 100)
        .sort((a, b) => a.eta - b.eta)
        .slice(0, wanted);
      for (const h of helpers) h.p.summonTo(ctx, realm, 'Answering the rift');
    }
    this.sim.society.campaigns.onRift(realm);
  }

  update(ctx: Ctx, dt: number): void {
    // The dark is when the Hollow come through.
    this.timer -= dt * (this.sim.day.isNight ? 1.7 : 1);
    const alive = this.sim.hollow.filter((h) => h.alive && h.kind !== 'nest' && !h.realm.isWilds).length;
    if (this.timer <= 0) {
      this.timer = 22 + Math.random() * 18;
      if (alive < 48 && this.list.length < 4) this.open(ctx);
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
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
          this.list.splice(i, 1);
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
          const h = this.sim.spawnHollow(kind, r.realm, p, r.pack);
          r.spawned.push(h);
          r.pack.spawning = r.toSpawn.length > 0;
          if (h.great) this.sim.ping(p, 6, h, r.realm);
        }
      } else if (r.t > 4 && r.closing === 0) {
        r.closing = 0.001;
        r.pack.spawning = false;
      }
    }
    // Announce realms cleared of their rift's spawn.
    for (const r of this.history) {
      if (r.announcedSafe || r.toSpawn.length || r.spawned.some((h) => h.alive)) continue;
      r.announcedSafe = true;
      r.log.cleared = this.sim.time;
      let best: Person | null = null;
      for (const p of this.sim.people) if (p.realm === r.realm && p.isWielder && p.alive && (!best || p.kills > best.kills)) best = p;
      this.sim.event('victory', `${r.realm.def.name} is safe again${best ? ` — ${best.name} led the defence` : ''}`, '#7dffb0', r.realm);
    }
    this.history = this.history.filter((r) => !r.announcedSafe);
  }
}
