/**
 * What carries people between realms. On land: horses, but also elven stags, war boars, flying
 * carpets, dwarven steam wagons, sky-cycles and carts of bone, by the traveller's people and
 * craft. To the realms apart: gryphons and balloons, great turtles, and carts on a rail. At sea: small sailing ships, swan boats, paddle steamers and skiffs of living crystal.
 *
 * Horses, stags and boars are the animals of creatures.ts. The small ship comes from the part
 * library (land.glb); without it its riders glide along on a glowing disc. The rest are built
 * here, each two or three draws.
 */
import * as THREE from 'three';
import { creature, creatureMaterials, strideRate, type Pose } from '../nature/creatures';
import { glowMat } from '../drawing/effects';
import type { Way } from '../land/land';
import { model } from '../drawing/models';
import { hull as shipHull, painted, shape, shining, type Sculpt } from '../drawing/shape';
import { surfaced } from '../drawing/surfaces';

export type LandRide = 'horse' | 'stag' | 'boar' | 'carpet' | 'steam' | 'cycle' | 'bones';
export type SeaRide = 'sloop' | 'swan' | 'paddle' | 'crystal';
/** To and from the realms no road leads to: through the air, down to the sea bed, and under the ground. */
type FarRide = 'gryphon' | 'balloon' | 'turtle' | 'cart';
type AnyRide = LandRide | SeaRide | FarRide;

const COATS = [0x5a3a24, 0x3a2618, 0x8a6a48, 0x2a2422, 0xb09a80, 0x74492c];
/** Animals to ride: their model, its size, and their coat if they come in several colours. */
const MOUNTS: Partial<Record<AnyRide, { body: string; size: number; coats?: number[] }>> = {
  horse: { body: 'horse', size: 1, coats: COATS },
  stag: { body: 'stag', size: 1.25 },
  boar: { body: 'hog', size: 1 },
  gryphon: { body: 'gryphon', size: 1.5 },
  turtle: { body: 'turtle', size: 2.3 },
};
let hull: THREE.MeshStandardMaterial | null = null;
let rig: THREE.MeshStandardMaterial | null = null;
const cloth = new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.95, side: THREE.DoubleSide });

/** Height of the traveller's feet above the road or the water, and whether they sit astride. */
const SEATS: Record<AnyRide, { up: number; astride: boolean }> = {
  horse: { up: 0.56, astride: true },
  stag: { up: 0.68, astride: true },
  boar: { up: 0.42, astride: true },
  carpet: { up: 1.02, astride: false },
  steam: { up: 0.95, astride: false },
  cycle: { up: 0.35, astride: true },
  bones: { up: 0.85, astride: false },
  sloop: { up: 0.6, astride: false },
  swan: { up: 0.5, astride: false },
  paddle: { up: 0.75, astride: false },
  crystal: { up: 0.5, astride: false },
  gryphon: { up: 0.98, astride: true },
  balloon: { up: 0.3, astride: false },
  turtle: { up: 1.24, astride: false },
  cart: { up: 0.62, astride: false },
};

/**
 * What someone travels by. `standing`: their body cannot sit astride, so they need something to
 * stand or sit in.
 */
export function rideFor(race: string, craft: string | null, id: number, standing: boolean): { land: LandRide; sea: SeaRide; air: 'gryphon' | 'balloon' } {
  const sea: SeaRide = craft === 'engineer' || race === 'dwarf' ? 'paddle'
    : craft === 'arcane' || craft === 'psychic' || craft === 'phantom' ? 'crystal'
    : race === 'elf' || race === 'halfelf' ? 'swan' : 'sloop';
  let land: LandRide;
  if (race === 'risen') land = 'bones';
  else if (craft === 'tempo') land = 'cycle';
  else if (craft === 'engineer' || race === 'dwarf') land = 'steam';
  else if (craft === 'arcane' || craft === 'psychic' || craft === 'phantom') land = 'carpet';
  else if (race === 'elf' || craft === 'wildcaller') land = 'stag';
  else if (race === 'orc' || race === 'troll') land = 'boar';
  else land = id % 3 ? 'horse' : id % 2 ? 'cycle' : 'stag';
  if (standing && SEATS[land].astride) land = race === 'orc' || race === 'troll' ? 'bones' : id % 2 ? 'carpet' : 'steam';
  return { land, sea, air: standing || craft === 'engineer' ? 'balloon' : 'gryphon' };
}

const BRASS = 0xc09040;
const IRON = 0x3a3e46;
const WOOD = 0x6a4a30;

/** Built rides: painted body, glowing parts, and a part that spins (wheels). */
const BUILT: Partial<Record<AnyRide, { body: (s: Sculpt) => void; glow?: (s: Sculpt) => void; part?: (s: Sculpt) => void; at?: [number, number, number][] }>> = {
  carpet: {
    body: (s) => {
      const g = (w: number, l: number, y: number) => {
        const p = new THREE.PlaneGeometry(w, l, 4, 14).rotateX(-Math.PI / 2);
        const a = p.attributes['position'] as THREE.BufferAttribute;
        for (let i = 0; i < a.count; i++) a.setY(i, y + Math.sin(a.getZ(i) * 2.1) * 0.09 + Math.abs(a.getX(i)) * 0.05);
        p.computeVertexNormals();
        return p;
      };
      s.add(g(1.9, 3.1, 0.94), 0x7a1c3a).add(g(1.6, 2.8, 0.955), 0xc89a3a).add(g(1.44, 2.64, 0.97), 0x2a2a6a).add(g(0.7, 1.4, 0.985), 0xc84a3a);
      for (const x of [-0.95, 0.95]) for (const z of [-1.55, 1.55]) s.rod(0.02, 0.07, 0.3, 0xe0b850, [x, 0.84 + Math.sin(z * 2.1) * 0.09, z], [0, 0, 0], 6);
      for (let i = 0; i < 9; i++) for (const z of [-1.6, 1.6]) s.box([0.03, 0.02, 0.16], 0xe0b850, [-0.8 + i * 0.2, 0.96 + Math.sin(z * 2.1) * 0.09, z]);
    },
    glow: (s) => s.ring(0.42, 0.025, 0xffd870, [0, 1.0, 0], [Math.PI / 2, 0, 0], 2.4, 24).ring(0.9, 0.03, 0x9a7aff, [0, 0.35, 0], [Math.PI / 2, 0, 0], 1.6, 28),
  },
  steam: {
    body: (s) => {
      s.box([1.7, 0.22, 3.1], WOOD, [0, 0.84, 0]).box([1.78, 0.1, 3.2], BRASS, [0, 0.95, 0]);
      for (const x of [-0.85, 0.85]) s.box([0.08, 0.5, 1.5], 0x7a2a22, [x, 1.2, -0.7]);
      s.box([1.7, 0.6, 0.1], 0x7a2a22, [0, 1.25, -1.45]);
      // Boiler, bands, dome and funnel.
      s.rod(0.46, 0.46, 1.25, IRON, [0, 1.36, 0.92], [Math.PI / 2, 0, 0], 16).ball(0.46, IRON, [0, 1.36, 1.54], [1, 1, 0.4]);
      for (const z of [0.4, 0.92, 1.44]) s.ring(0.47, 0.035, BRASS, [0, 1.36, z], [0, 0, 0], 1, 18);
      s.rod(0.13, 0.13, 0.85, IRON, [0, 2.1, 1.25], [0, 0, 0], 10).rod(0.23, 0.14, 0.24, BRASS, [0, 2.6, 1.25], [0, 0, 0], 10).ball(0.18, BRASS, [0, 1.84, 0.7]);
      s.tube([[0.4, 1.5, 0.5], [0.62, 1.7, 0.7], [0.6, 1.3, 1.1], [0.5, 1, 1.2]], 0.04, BRASS, 6).ring(0.2, 0.03, BRASS, [0, 1.95, 0.3], [0.9, 0, 0]);
    },
    glow: (s) => s.ball(0.12, 0xffd080, [0.42, 1.2, 1.72], 1, 3, 8).ball(0.12, 0xffd080, [-0.42, 1.2, 1.72], 1, 3, 8).box([0.36, 0.2, 0.04], 0xff6a20, [0, 1.22, 1.72], [0, 0, 0], 2.4),
    part: (s) => {
      s.ring(0.55, 0.07, IRON, [0, 0, 0], [0, Math.PI / 2, 0], 1, 22).ring(0.47, 0.035, BRASS, [0, 0, 0], [0, Math.PI / 2, 0], 1, 22).rod(0.12, 0.12, 0.22, BRASS, [0, 0, 0], [0, 0, Math.PI / 2], 10);
      for (let i = 0; i < 4; i++) s.box([0.06, 1.02, 0.07], WOOD, [0, 0, 0], [(i / 4) * Math.PI, 0, 0]);
    },
    at: [[0.98, 0.6, 1.02], [-0.98, 0.6, 1.02], [0.98, 0.6, -0.98], [-0.98, 0.6, -0.98]],
  },
  cycle: {
    body: (s) => {
      s.ball(0.32, 0x23262e, [0, 0.95, 0.1], [0.75, 0.62, 3]).ball(0.24, 0xd8dce4, [0, 1.06, 0.42], [0.8, 0.7, 2.5]).box([0.4, 0.12, 0.7], 0x15161a, [0, 1.2, -0.28]).rod(0.02, 0.28, 0.9, 0xd8dce4, [0, 0.94, 1.32], [Math.PI / 2, 0, 0], 4);
      for (const x of [-1, 1]) s.box([0.5, 0.05, 0.75], 0xd8dce4, [x * 0.5, 0.92, -0.72], [0, x * 0.35, x * 0.25]).tube([[0, 1.25, 0.72], [x * 0.22, 1.42, 0.62], [x * 0.36, 1.4, 0.45]], 0.025, 0x4a4e58, 5).rod(0.12, 0.09, 0.55, 0x4a4e58, [x * 0.28, 0.82, -0.98], [Math.PI / 2, 0, 0], 9);
    },
    glow: (s) => {
      s.ring(0.38, 0.045, 0xd4ff3a, [0, 0.58, 0.92], [Math.PI / 2, 0, 0], 2.6, 24).ring(0.42, 0.05, 0xd4ff3a, [0, 0.58, -0.72], [Math.PI / 2, 0, 0], 2.6, 24).box([0.3, 0.05, 0.05], 0xffffff, [0, 1.02, 1.62], [0, 0, 0], 3);
      for (const x of [-1, 1]) s.rod(0.02, 0.1, 0.5, 0x7affff, [x * 0.28, 0.82, -1.45], [-Math.PI / 2, 0, 0], 8, 2.4);
    },
  },
  bones: {
    body: (s) => {
      const bone = 0xd8ceb4;
      s.box([1.6, 0.16, 2.5], 0x3a2e28, [0, 0.8, 0]);
      for (let i = 0; i < 6; i++) for (const x of [-1, 1]) s.tube([[x * 0.78, 0.8, -1.05 + i * 0.4], [x * 1.05, 1.25, -1.1 + i * 0.4], [x * 0.8, 1.75, -1.2 + i * 0.4]], 0.045, bone, 5);
      s.ball(0.34, bone, [0, 1.25, 1.55], [0.95, 0.9, 1.3]).box([0.4, 0.2, 0.5], bone, [0, 0.95, 1.8]).rod(0, 0.1, 0.6, 0x2a2024, [0.28, 1.62, 1.4], [-0.6, 0, -0.5], 6).rod(0, 0.1, 0.6, 0x2a2024, [-0.28, 1.62, 1.4], [-0.6, 0, 0.5], 6);
      s.rod(0.04, 0.05, 2, 0x3a2e28, [0.7, 1.8, -1.1], [0, 0, 0], 5).rod(0.04, 0.05, 2, 0x3a2e28, [-0.7, 1.8, -1.1], [0, 0, 0], 5).cloth(1.3, 1.5, 0.15, 0x3a1c4a, [0, 2.7, -1.1]);
    },
    glow: (s) => s.ball(0.09, 0x6affb0, [0.14, 1.3, 1.92], 1, 3, 7).ball(0.09, 0x6affb0, [-0.14, 1.3, 1.92], 1, 3, 7).ball(0.12, 0x6affb0, [0.7, 2.85, -1.1], 1, 2.6, 7).ball(0.12, 0x6affb0, [-0.7, 2.85, -1.1], 1, 2.6, 7),
    part: (s) => {
      s.ring(0.5, 0.06, 0xd8ceb4, [0, 0, 0], [0, Math.PI / 2, 0], 1, 18).ball(0.13, 0xd8ceb4);
      for (let i = 0; i < 3; i++) s.rod(0.035, 0.035, 0.96, 0xd8ceb4, [0, 0, 0], [(i / 3) * Math.PI, 0, 0], 5);
    },
    at: [[0.95, 0.55, 0.75], [-0.95, 0.55, 0.75], [0.95, 0.55, -0.8], [-0.95, 0.55, -0.8]],
  },
  swan: {
    body: (s) => {
      shipHull(s, 5.4, 1.9, 0.75, 0.5, 0xf2efe8, 0xb89a70, 0xd8b050);
      s.tube([[0, 0.6, 2.4], [0, 1.6, 3.1], [0, 2.7, 2.7], [0, 3.15, 2.95]], 0.17, 0xf2efe8, 9).ball(0.27, 0xf2efe8, [0, 3.2, 3.05], [0.85, 0.85, 1.25]).rod(0, 0.13, 0.5, 0xe8922a, [0, 3.12, 3.55], [Math.PI / 2, 0, 0], 7);
      for (const x of [-1, 1]) for (let i = 0; i < 5; i++) s.ball(0.5, i % 2 ? 0xe6e2da : 0xf6f4ee, [x * (0.95 + i * 0.05), 0.9 + i * 0.17, -0.2 - i * 0.5], [0.16, 0.6, 1.7], 1, 8);
      for (const x of [-1, 1]) s.ball(0.045, 0x141414, [x * 0.2, 3.26, 3.2], 1, 1, 6);
    },
    glow: (s) => s.ball(0.14, 0xffe0a0, [0, 1.3, -2.45], 1, 3, 8).ring(0.3, 0.03, 0xffd870, [0, 3.55, 2.95], [Math.PI / 2, 0, 0], 2.4),
  },
  paddle: {
    body: (s) => {
      shipHull(s, 6, 2, 0.85, 0.6, 0x5a4636, 0x8a6a48, BRASS);
      s.rod(0.42, 0.42, 1.5, IRON, [0, 1.15, 0.9], [Math.PI / 2, 0, 0], 14).rod(0.15, 0.15, 1.8, IRON, [0, 2.1, 1.2], [0, 0, 0], 10).rod(0.26, 0.16, 0.28, BRASS, [0, 3.1, 1.2], [0, 0, 0], 10).box([1.3, 0.1, 1.5], 0x7a2a22, [0, 2.7, -1.4]);
      for (const x of [-0.58, 0.58]) for (const z of [-2.05, -0.75]) s.rod(0.04, 0.04, 2, BRASS, [x, 1.65, z], [0, 0, 0], 6);
      for (const x of [-1, 1]) s.ring(0.98, 0.07, BRASS, [x * 1.45, 0.55, 0], [0, Math.PI / 2, 0], 1, 24);
    },
    glow: (s) => s.box([0.4, 0.22, 0.05], 0xff6a20, [0, 1.05, 1.68], [0, 0, 0], 2.4).ball(0.13, 0xffd080, [0, 1.35, 2.85], 1, 3, 8),
    part: (s) => {
      for (let i = 0; i < 8; i++) s.box([0.55, 0.34, 0.05], 0x9a5a34, [0, Math.cos((i / 8) * Math.PI * 2) * 0.76, Math.sin((i / 8) * Math.PI * 2) * 0.76], [(i / 8) * Math.PI * 2, 0, 0]).box([0.06, 0.8, 0.05], IRON, [0, Math.cos((i / 8) * Math.PI * 2) * 0.4, Math.sin((i / 8) * Math.PI * 2) * 0.4], [(i / 8) * Math.PI * 2, 0, 0]);
    },
    at: [[1.45, 0.55, 0], [-1.45, 0.55, 0]],
  },
  crystal: {
    body: (s) => {
      shipHull(s, 5.6, 1.6, 0.6, 0.4, 0x3a5a9a, 0x24385e, 0xbfe0ff);
      for (const x of [-1, 1]) s.gem(0.5, 0x7aa8e8, [x * 0.85, 0.65, -1.5], [0.35, 1.5, 0.9], [0.5, 0, x * -0.4]).gem(0.4, 0x7aa8e8, [x * 0.8, 0.6, 0.4], [0.3, 1.2, 0.8], [0.4, 0, x * -0.4]);
      s.gem(0.5, 0x9ac4ff, [0, 0.9, 2.85], [0.4, 0.7, 2], [-0.4, 0, 0]);
    },
    glow: (s) => s.add(new THREE.CircleGeometry(1.45, 3), 0x7ab8ff, [0, 2.6, 0.3], [0, 0.15, Math.PI / 2], [1.5, 0.8, 1], 0.9).gem(0.2, 0xd0f0ff, [0, 4.6, 0.3], [0.8, 1.8, 0.8], undefined, 3).rod(0.03, 0.03, 4, 0xbfe0ff, [0, 2.4, 0.3], [0, 0, 0], 5, 1.6),
  },
  balloon: {
    body: (s) => {
      // The gores of the bag, two colours by turns.
      for (let k = 0; k < 12; k++) s.add(new THREE.SphereGeometry(2.3, 3, 14, (k / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI * 0.86), k % 2 ? 0xf0e4d0 : 0x4a8ac0, [0, 6.1, 0], [0, 0, 0], [1, 1.18, 1]);
      s.ring(1, 0.07, BRASS, [0, 3.55, 0], [Math.PI / 2, 0, 0], 1, 20).ball(0.2, BRASS, [0, 8.85, 0], 1, 1, 8);
      s.rod(0.72, 0.6, 0.86, 0x9a7044, [0, 0.62, 0], undefined, 14).rod(0.66, 0.66, 0.06, 0x5e4426, [0, 0.27, 0], undefined, 14).ring(0.73, 0.07, 0x6a4a2a, [0, 1.06, 0], [Math.PI / 2, 0, 0], 1, 20);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        s.tube([[Math.cos(a) * 0.72, 1.05, Math.sin(a) * 0.72], [Math.cos(a) * 0.95, 3.55, Math.sin(a) * 0.95]], 0.018, 0x3a2c1e, 4);
        s.ball(0.12, 0xa8885a, [Math.cos(a + 0.5) * 0.78, 0.62, Math.sin(a + 0.5) * 0.78], [1, 1.5, 1], 1, 6);
      }
      s.rod(0.14, 0.1, 0.3, IRON, [0, 2.75, 0], undefined, 8);
    },
    glow: (s) => s.rod(0, 0.13, 0.7, 0xffa040, [0, 3.2, 0], undefined, 8, 2.6),
  },
  cart: {
    body: (s) => {
      s.box([1.35, 0.12, 1.9], IRON, [0, 0.55, 0]).box([1.5, 0.75, 0.1], 0x7a5230, [0, 0.98, 1], [-0.18, 0, 0]).box([1.5, 0.75, 0.1], 0x7a5230, [0, 0.98, -1], [0.18, 0, 0]);
      for (const x of [-1, 1]) {
        s.box([0.1, 0.75, 2.1], 0x7a5230, [x * 0.74, 0.98, 0], [0, 0, x * -0.16]).box([0.14, 0.09, 2.3], IRON, [x * 0.8, 1.36, 0]);
        for (const z of [-0.7, 0.7]) s.box([0.13, 0.85, 0.09], IRON, [x * 0.77, 0.98, z], [0, 0, x * -0.16]);
      }
      s.tube([[0, 1.3, 1.08], [0, 1.9, 1.3], [0, 2.15, 1.65]], 0.04, IRON, 5);
    },
    glow: (s) => s.ball(0.17, 0xffd080, [0, 2, 1.7], [1, 1.25, 1], 3, 8),
    part: (s) => s.rod(0.27, 0.27, 0.1, IRON, [0, 0, 0], [0, 0, Math.PI / 2], 14).rod(0.08, 0.08, 0.16, BRASS, [0, 0, 0], [0, 0, Math.PI / 2], 8),
    at: [[0.62, 0.27, 0.62], [-0.62, 0.27, 0.62], [0.62, 0.27, -0.62], [-0.62, 0.27, -0.62]],
  },
};

/** One of every ride, to be drawn once while loading so that none is built mid-journey. */
export function everyRide(): THREE.Group {
  const g = new THREE.Group();
  for (const land of ['horse', 'stag', 'boar', 'carpet', 'steam', 'cycle', 'bones'] as const) {
    for (const sea of ['sloop', 'swan', 'paddle', 'crystal'] as const) {
      if (sea !== 'sloop' && land !== 'horse') continue;
      const r = new Ride(0, 0xffffff, { land, sea, air: land === 'stag' ? 'balloon' : 'gryphon' });
      for (const way of ['sea', 'air', 'dive', 'shaft'] as const) r.set(way);
      g.add(r.group);
    }
  }
  return g;
}

interface Built {
  group: THREE.Group;
  /** Wheels. */
  parts: THREE.Object3D[];
  animal?: { pose: Pose; hip: number; afloat: boolean; set(p: Pose): void };
}

export class Ride {
  readonly group = new THREE.Group();
  private readonly made = new Map<AnyRide, Built>();
  private phase = Math.random() * 6;
  private kind: AnyRide;

  constructor(private readonly id: number, private readonly color: THREE.ColorRepresentation, private readonly use: { land: LandRide; sea: SeaRide; air: 'gryphon' | 'balloon' }) {
    this.kind = use.land;
    this.set('road');
  }

  /** Feet above the road or water. */
  get seat(): number {
    return SEATS[this.kind].up;
  }

  get astride(): boolean {
    return SEATS[this.kind].astride;
  }

  set(way: Way): void {
    this.kind = way === 'sea' ? this.use.sea : way === 'air' ? this.use.air : way === 'dive' ? 'turtle' : way === 'shaft' ? 'cart' : this.use.land;
    let m = this.made.get(this.kind);
    if (!m) {
      m = this.build(this.kind);
      this.made.set(this.kind, m);
      this.group.add(m.group);
    }
    for (const o of this.made.values()) o.group.visible = o === m;
  }

  private build(kind: AnyRide): Built {
    const g = new THREE.Group();
    const parts: THREE.Object3D[] = [];
    const mount = MOUNTS[kind];
    if (mount) {
      const body = creature(mount.body);
      const { skin, shade, set } = creatureMaterials(body, mount.coats?.[this.id % mount.coats.length]);
      const m = new THREE.Mesh(body.geo, skin);
      m.customDepthMaterial = shade;
      m.castShadow = m.receiveShadow = true;
      m.scale.setScalar(mount.size);
      g.add(m);
      const pose: Pose = { phase: this.phase, swing: 0, gallop: 0, head: 0, turn: 0, lie: 0, seed: (this.id * 0.618) % 1, gaze: 0 };
      set(pose);
      return { group: g, parts, animal: { pose, hip: body.hip * mount.size, afloat: !!body.motion, set } };
    }
    const b = BUILT[kind];
    if (b) {
      g.add(painted(shape(`ride-${kind}`, b.body)));
      if (b.glow) g.add(shining(shape(`ride-${kind}-glow`, b.glow)));
      for (const p of b.at ?? []) {
        const m = painted(shape(`ride-${kind}-part`, b.part!));
        m.position.set(...p);
        parts.push(m);
        g.add(m);
      }
      return { group: g, parts };
    }
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    const hullGeo = model('boat_hull');
    if (kind === 'sloop' && hullGeo) {
      hull ??= surfaced(new THREE.MeshStandardMaterial({ color: 0x6a4428, roughness: 0.8 }), 'planks');
      rig ??= surfaced(new THREE.MeshStandardMaterial({ color: 0x4e3626, roughness: 0.85 }), 'planks', 0.6);
      // The passenger stands aft of the mast.
      for (const [name, mat] of [['boat_hull', hull], ['boat_rig', rig], ['boat_sail', cloth]] as const) add(model(name)!, mat).position.z = 1.5;
    } else add(new THREE.CylinderGeometry(0.7, 0.7, 0.08, 20).translate(0, 0.5, 0), glowMat(this.color, 2, 0.8));
    return { group: g, parts };
  }

  /** Gallop, roll or sail. `speed` in metres a second. */
  update(dt: number, speed: number): void {
    // The stride lengthens with speed rather than the legs blurring.
    this.phase += dt * Math.min(15, 4 + speed * 0.35);
    const { group: g, parts, animal } = this.made.get(this.kind)!;
    if (animal) {
      const { pose, hip } = animal;
      const ease = 1 - Math.exp(-dt * 4);
      if (animal.afloat) {
        // Beat, beat, and glide.
        const beat = 0.35 + 0.65 * THREE.MathUtils.smoothstep(Math.sin(this.phase * 0.12), -0.3, 0.4);
        pose.swing += (beat - pose.swing) * ease;
        pose.phase += dt * (this.kind === 'turtle' ? 3.2 : 6.5) * (0.6 + 0.4 * pose.swing);
        animal.set(pose);
        g.position.y = -Math.sin(pose.phase) * 0.12 * pose.swing;
        return;
      }
      const running = THREE.MathUtils.smoothstep(speed, 3, 7);
      pose.gallop += (running - pose.gallop) * ease;
      pose.swing += ((speed > 0.1 ? 0.38 + running * 0.36 : 0) - pose.swing) * ease;
      pose.phase += dt * strideRate(hip, speed, pose.swing, pose.gallop);
      animal.set(pose);
      g.position.y = pose.gallop * Math.max(0, Math.sin(pose.phase + 2.2)) * hip * 0.16;
      g.rotation.x = pose.gallop * Math.sin(pose.phase + 0.9) * 0.06;
      return;
    }
    const p = this.phase;
    if (this.kind === 'balloon') {
      g.rotation.z = Math.sin(p * 0.11) * 0.05;
      g.rotation.x = Math.sin(p * 0.09 + 2) * 0.05;
    } else if (this.kind === this.use.sea) {
      g.rotation.z = Math.sin(p * 0.16) * 0.06;
      g.rotation.x = Math.sin(p * 0.21 + 1) * 0.035;
      g.position.y = Math.sin(p * 0.13) * 0.12;
    } else if (this.kind === 'carpet' || this.kind === 'cycle') {
      g.position.y = Math.sin(p * 0.22) * 0.09;
      g.rotation.z = Math.sin(p * 0.17) * 0.07;
      g.rotation.x = Math.sin(p * 0.26) * 0.04;
    }
    if (!parts.length) return;
    for (const w of parts) w.rotation.x += dt * Math.min(18, speed * 0.6);
    if (this.kind !== this.use.sea) g.position.y = Math.abs(Math.sin(p * 1.3)) * 0.03;
  }
}
