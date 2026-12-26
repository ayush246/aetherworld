/**
 * Bodies of the newer Hollow (stalker, hexer, bulwark, burster, tyrant) and of the outlaws, and how
 * they move. Parts come from the library made in Blender (tools/blender/kit.py).
 */
import * as THREE from 'three';
import { turn } from '../actor';
import { model } from '../drawing/models';
import { RisenBody, risenReady } from '../people/risen';
import { core, coreMat, edged } from './glass';
import type { HollowKind, Outlaw } from './squads';

export type Parts = Record<string, THREE.Object3D>;

/** How somebody is moving, for posing them. */
export interface Pose {
  t: number;
  dt: number;
  /** 0 standing … 1 full stride. */
  stride: number;
  speed: number;
  /** Raising an arm to strike. */
  windup: boolean;
  /** Just struck: 1 … 0. */
  blow: number;
  /** Bracing behind a shield. */
  guard: boolean;
  /** About to burst: 0 … 1. */
  fuse: number;
}

/** Height of the middle of each body above the ground. */
const LIFT = { stalker: 0.95, hexer: 1.5, bulwark: 1.12, burster: 1, tyrant: 2 } as const;
type Glass = keyof typeof LIFT;
const isGlass = (k: HollowKind): k is Glass => k in LIFT;

/** Build one of the newer Hollow into `group`. Null without the part library: the caller has a stand-in. */
export function glassBody(kind: HollowKind, group: THREE.Group): Parts | null {
  if (!isGlass(kind) || !model(`${kind}_body`)) return null;
  const p: Parts = {};
  const body = new THREE.Group();
  body.position.y = LIFT[kind];
  const part = (key: string, name: string, x: number, y: number, z: number, parent: THREE.Object3D = body) => {
    const m = edged(model(`${kind}_${name}`)!);
    m.position.set(x, y, z);
    parent.add(m);
    return (p[key] = m);
  };
  const eye = (name: string, on: THREE.Object3D) => on.add(new THREE.Mesh(model(name)!, coreMat));
  body.add(edged(model(`${kind}_body`)!));
  if (kind === 'stalker') {
    eye('stalker_eye', part('head', 'head', 0, 0.12, 0.62));
    part('tail', 'tail', 0, 0.06, -0.6);
    for (const s of [-1, 1]) {
      part(s < 0 ? 'legL' : 'legR', 'leg', 0.17 * s, 0, 0.42);
      part(s < 0 ? 'hindL' : 'hindR', 'leg', 0.16 * s, 0.02, -0.45);
    }
    body.add(core(0.4, 0, -0.05, 0.2));
  } else if (kind === 'hexer') {
    part('head', 'head', 0, 0.86, 0.02);
    p['head'].add(core(0.42, 0, 0, 0.05));
    body.add(core(0.55, 0, 0.2, 0.2));
    for (const s of [-1, 1]) part(s < 0 ? 'armL' : 'armR', 'arm', 0.4 * s, 0.42, 0);
    const staff = part('staff', 'staff', 0, -0.9, 0.4, p['armR']);
    staff.add((p['orb'] = core(0.5, 0, 1.12, 0)));
  } else if (kind === 'bulwark') {
    part('head', 'head', 0, 1.08, 0.02);
    const look = new THREE.Mesh(model('sentinel_eye')!, coreMat);
    look.position.set(0, 0.06, 0.24);
    p['head'].add(look);
    body.add(core(0.8, 0, 0.12, 0.36));
    for (const s of [-1, 1]) {
      part(s < 0 ? 'armL' : 'armR', 'arm', 0.74 * s, 0.6, 0);
      part(s < 0 ? 'legL' : 'legR', 'leg', 0.28 * s, -0.3, 0);
    }
    part('shield', 'shield', 0.42, -0.15, 0.78);
  } else if (kind === 'burster') {
    body.add((p['heart'] = core(1.1, 0, 0, 0)));
    for (let i = 0; i < 3; i++) part(`leg${i}`, 'leg', 0, 0, 0).rotation.y = (i / 3) * Math.PI * 2;
  } else {
    const head = part('head', 'head', 0, 2.05, 0.18);
    eye('tyrant_eye', head);
    body.add((p['heart'] = core(1.6, 0, 0.3, 0.72)));
    for (const s of [-1, 1]) {
      part(s < 0 ? 'armL' : 'armR', 'arm', 1.5 * s, 1.0, 0);
      part(s < 0 ? 'legL' : 'legR', 'leg', 0.55 * s, -0.08, 0);
    }
    body.position.y = LIFT.tyrant;
  }
  group.add(body);
  p['body'] = body;
  return p;
}

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * Math.min(1, rate * dt);

export function poseGlass(kind: HollowKind, p: Parts, m: Pose): void {
  const { t, dt, stride, windup, blow } = m;
  const body = p['body'];
  if (kind === 'stalker') {
    const s = t * (6 + stride * 6);
    // Trotting in pairs; at speed the back arches and the legs gather.
    const swing = stride * 0.85;
    p['legL'].rotation.x = Math.sin(s) * swing;
    p['legR'].rotation.x = Math.sin(s + 0.7) * swing;
    p['hindL'].rotation.x = Math.sin(s + Math.PI) * swing;
    p['hindR'].rotation.x = Math.sin(s + Math.PI + 0.7) * swing;
    body.rotation.x = ease(body.rotation.x, windup ? 0.28 : Math.sin(s) * 0.07 * stride - blow * 0.35, 12, dt);
    body.position.y = LIFT.stalker - (windup ? 0.18 : 0) + Math.abs(Math.sin(s)) * 0.09 * stride;
    p['head'].rotation.x = ease(p['head'].rotation.x, windup ? -0.35 : blow > 0 ? 0.3 : 0.1 + Math.sin(t * 1.7) * 0.08, 10, dt);
    p['head'].rotation.y = Math.sin(t * 0.9) * 0.25 * (1 - stride);
    p['tail'].rotation.y = Math.sin(t * 3) * 0.4;
    p['tail'].rotation.x = 0.15 + Math.sin(t * 2.1) * 0.1;
  } else if (kind === 'hexer') {
    body.position.y = LIFT.hexer + 0.12 + Math.sin(t * 1.6) * 0.13;
    body.rotation.x = ease(body.rotation.x, stride * 0.28, 5, dt);
    body.rotation.z = Math.sin(t * 1.1) * 0.05;
    const lift = windup ? -1.9 : blow > 0 ? -1.2 : -0.35;
    p['armR'].rotation.x = ease(p['armR'].rotation.x, lift, 9, dt);
    p['armL'].rotation.x = ease(p['armL'].rotation.x, windup ? -1.6 : -0.5 + Math.sin(t * 1.3) * 0.15, 9, dt);
    p['armL'].rotation.z = -0.25;
    // The staff stays upright however the arm is held.
    p['staff'].rotation.x = -p['armR'].rotation.x - body.rotation.x;
    p['orb'].scale.setScalar(0.5 * (windup ? 1.7 : 1 + Math.sin(t * 4) * 0.12));
    p['orb'].rotation.y = t * 2;
  } else if (kind === 'burster') {
    const s = t * (5 + stride * 9);
    for (let i = 0; i < 3; i++) p[`leg${i}`].rotation.x = Math.sin(s + i * 2.1) * 0.3 * (0.15 + stride);
    body.position.y = LIFT.burster + Math.abs(Math.sin(s)) * 0.14 * stride;
    body.rotation.z = Math.sin(s) * 0.12 * stride;
    p['heart'].scale.setScalar(1.1 * (1 + m.fuse * (0.8 + Math.sin(t * 40) * 0.25) + Math.sin(t * 5) * 0.06));
    body.scale.setScalar(1 + m.fuse * 0.22);
  } else {
    // Those who walk upright: bulwark and tyrant.
    const big = kind === 'tyrant';
    const s = Math.sin(t * (big ? 3.4 : 5.5)) * stride;
    p['legL'].rotation.x = s * 0.6;
    p['legR'].rotation.x = -s * 0.6;
    body.position.y = LIFT[big ? 'tyrant' : 'bulwark'] + Math.abs(s) * 0.06;
    body.rotation.z = s * 0.04;
    body.rotation.x = ease(body.rotation.x, blow > 0 ? 0.25 : windup ? -0.15 : 0.04, 9, dt);
    p['armL'].rotation.x = ease(p['armL'].rotation.x, windup ? -2.7 : blow > 0 ? -0.3 : -s * 0.4, 12, dt);
    if (big) {
      p['armR'].rotation.x = ease(p['armR'].rotation.x, windup ? -2.7 : blow > 0 ? -0.3 : s * 0.4, 12, dt);
      p['head'].rotation.y = Math.sin(t * 0.7) * 0.2;
      p['heart'].scale.setScalar(1.6 * (1 + Math.pow(Math.max(0, Math.sin(t * 2.4)), 8) * 0.3));
    } else {
      // The shield goes up in front of them when they are being shot at.
      p['armR'].rotation.x = -1.05;
      const sh = p['shield'].position;
      sh.x = ease(sh.x, m.guard ? 0.1 : 0.62, 7, dt);
      sh.y = ease(sh.y, m.guard ? 0.12 : -0.1, 7, dt);
      p['shield'].rotation.y = ease(p['shield'].rotation.y, m.guard ? 0 : 0.5, 7, dt);
    }
  }
}

// ------------------------------------------------------------------ outlaws

const steel = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, metalness: 0.85, roughness: 0.35 });
const wood = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.85 });
const cord = new THREE.MeshBasicMaterial({ color: 0xcfc6ae });
const cloth = new THREE.MeshStandardMaterial({ color: 0x7a1c1c, roughness: 0.95, side: THREE.DoubleSide });
const dark = new THREE.MeshStandardMaterial({ color: 0x231d1c, roughness: 0.95, side: THREE.DoubleSide });
for (const m of [steel, wood, cord, cloth, dark]) m.userData['shared'] = true;
const mask = new THREE.CylinderGeometry(0.43, 0.36, 0.3, 14, 1, true, -1.5, 3).translate(0, 0.28, 0.03);
const sash = new THREE.CylinderGeometry(0.44, 0.46, 0.16, 14, 1, true).scale(1, 1, 0.82);
const mantle = new THREE.CylinderGeometry(0.2, 0.56, 0.36, 14, 1, true).scale(1, 1, 0.84);
for (const g of [mask, sash, mantle]) g.userData['shared'] = true;

/** Which people take to the hills: [race, which of its bodies]. */
const FOLK: Record<Outlaw, [string, number][]> = {
  cutthroat: [['human', 1], ['human', 3], ['orc', 0], ['halfelf', 1], ['demon', 0]],
  marksman: [['human', 3], ['elf', 1], ['halfelf', 1]],
  captain: [['orc', 0], ['human', 1], ['troll', 0]],
};
const ARMS: Record<Outlaw, { hand: 'handslotr' | 'handslotl'; parts: [string, THREE.Material][] }> = {
  cutthroat: { hand: 'handslotr', parts: [['outlaw_blade', steel], ['outlaw_hilt', wood]] },
  marksman: { hand: 'handslotl', parts: [['outlaw_bow', wood], ['outlaw_string', cord]] },
  captain: { hand: 'handslotr', parts: [['outlaw_haft', wood], ['outlaw_axe', steel]] },
};

/** An outlaw's body, armed and masked, and how it moves. */
export class OutlawBody {
  private readonly body: RisenBody;
  private readonly arm: THREE.Object3D | undefined;
  private readonly other: THREE.Object3D | undefined;

  static ready(): boolean {
    return risenReady();
  }

  constructor(readonly kind: Outlaw, id: number, group: THREE.Group) {
    const [race, variant] = FOLK[kind][id % FOLK[kind].length];
    this.body = new RisenBody(variant, race);
    const { root } = this.body;
    if (kind === 'captain') root.scale.multiplyScalar(1.18);
    group.add(root);
    const { hand, parts } = ARMS[kind];
    const slot = root.getObjectByName(hand);
    for (const [name, mat] of parts) {
      const geo = model(name);
      if (!geo || !slot) continue;
      const m = new THREE.Mesh(geo, mat);
      m.scale.setScalar(1 / 0.82);
      m.castShadow = true;
      slot.add(m);
    }
    const wear = (bone: string, geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      root.getObjectByName(bone)?.add(m);
    };
    wear('head', mask, kind === 'captain' ? dark : cloth, 0);
    wear('chest', sash, cloth, -0.34);
    if (kind === 'captain') wear('chest', mantle, cloth, 0.12);
    this.arm = root.getObjectByName(kind === 'marksman' ? 'upperarml' : 'upperarmr');
    this.other = root.getObjectByName(kind === 'marksman' ? 'upperarmr' : 'upperarml');
  }

  private raise = 0;

  pose(m: Pose): void {
    const v = m.speed;
    if (v > 3) this.body.play('Running_A', 0.2, Math.min(1.5, v / 4.6));
    else if (v > 0.3) this.body.play('Walking_A', 0.25, Math.min(1.6, Math.max(0.6, v / 1.9)));
    else this.body.play(m.guard ? 'Taunt' : 'Idle_B', 0.25);
    this.body.update(m.dt);
    // On top of whatever the legs are doing: the weapon arm goes up and comes down.
    this.raise = ease(this.raise, m.windup ? 1 : m.blow > 0 ? -0.45 : 0, m.windup ? 9 : 18, m.dt);
    if (this.kind === 'marksman') {
      const k = Math.max(0, this.raise);
      this.arm?.rotateX(-k * 1.1);
      this.other?.rotateX(-k * 0.9);
    } else this.arm?.rotateX(-this.raise * 1.7);
  }

  fall(): void {
    this.body.play('Death_C_Skeletons', 0.1);
  }

  sink(dt: number): void {
    this.body.update(dt);
  }

  dispose(): void {
    this.body.dispose();
  }
}

/** Whether something in front of a shield bearer comes from the side the shield covers. */
export function covered(yaw: number, dx: number, dz: number): boolean {
  return Math.abs(turn(yaw, Math.atan2(dx, dz))) < 1.05;
}
