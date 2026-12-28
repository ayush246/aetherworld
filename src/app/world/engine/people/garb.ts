/**
 * Clothes. Fighters dress for their discipline (a flame crown, a wizard's hat, antlers, a winged
 * helm) under a mantle and tabard in their faction's colours. Townsfolk wear something for their
 * trade or their people: circlets, hoods, tall hats, horned helms, cloaks, packs and lanterns.
 *
 * Each garment is one merged shape hung on a joint and shared by everyone who wears it, so a
 * dressed person costs two or three more draws, and none from a distance (`Garb.show`).
 */
import * as THREE from 'three';
import type { Rig } from './character';
import { nativeFaction } from '../society/factions';
import { fitTo } from './proportions';
import { wings } from './wings';
import { painted, shape, shining, type Sculpt, type V3 } from '../drawing/shape';

/** The Nexus dresses in its own neutral colours. */
const NEUTRAL = { id: 'nexus', color: 0x2f7f98, trim: 0xe8e4d8 };
interface Livery {
  id: string;
  color: number;
  trim: number;
}
const liveryOf = (realm: string): Livery => nativeFaction(realm) ?? NEUTRAL;
const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k);

const GOLD = 0xd8a83a;
const STEEL = 0x9aa2b0;
const LEATHER = 0x5a3c26;

export class Garb {
  private readonly pieces: THREE.Object3D[] = [];
  private shown = true;

  hang(joint: THREE.Object3D, o: THREE.Object3D): void {
    joint.add(o);
    this.pieces.push(o);
  }

  /** Clothes are only worth drawing up close. */
  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    for (const p of this.pieces) p.visible = on;
  }

  /** Take everything off (the shapes are shared, so there is nothing to free). */
  strip(): void {
    for (const p of this.pieces) p.removeFromParent();
    this.pieces.length = 0;
  }
}

// ------------------------------------------------------------------ fighters

/** Headgear, about the head joint: the hood's middle is at y 0.13 and it is 0.17 across. */
const HEADS: Record<string, { paint?: (s: Sculpt, l: Livery) => void; glow?: (s: Sculpt) => void }> = {
  elemental: {
    paint: (s) => s.ring(0.165, 0.018, GOLD, [0, 0.21, -0.01], [Math.PI / 2, 0, 0]),
    glow: (s) => {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        s.rod(0, 0.032, 0.13 + (i % 3) * 0.05, i % 2 ? 0xff8a2a : 0xffc04a, [Math.sin(a) * 0.16, 0.3, Math.cos(a) * 0.16 - 0.01], [Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25], 5, 2.6);
      }
    },
  },
  psychic: {
    paint: (s) => s.ring(0.17, 0.014, 0xe8d8f4, [0, 0.2, -0.01], [Math.PI / 2 - 0.15, 0, 0]),
    glow: (s) => {
      s.ring(0.25, 0.012, 0xff6fe0, [0, 0.2, -0.2], [0, 0, 0], 2.6, 28);
      for (let i = 0; i < 7; i++) s.gem(0.034, 0xff9af0, [Math.sin((i / 7) * Math.PI * 2) * 0.25, 0.2 + Math.cos((i / 7) * Math.PI * 2) * 0.25, -0.2], [0.7, 1.5, 0.7], undefined, 2.8);
      s.gem(0.03, 0xff9af0, [0, 0.235, 0.165], [0.8, 1.3, 0.5], undefined, 3);
    },
  },
  arcane: {
    paint: (s, l) => {
      const felt = shade(l.color, 0.55);
      s.add(new THREE.CylinderGeometry(0.33, 0.36, 0.018, 20), felt, [0, 0.22, -0.02], [-0.08, 0, 0]).rod(0.1, 0.18, 0.2, felt, [0, 0.31, -0.02], [-0.08, 0, 0], 12).rod(0.045, 0.1, 0.19, felt, [0, 0.49, -0.06], [-0.35, 0, 0.12], 10).rod(0.008, 0.045, 0.17, felt, [-0.03, 0.62, -0.14], [-0.8, 0, 0.35], 8);
      s.ring(0.178, 0.016, l.trim, [0, 0.245, -0.02], [Math.PI / 2 - 0.08, 0, 0]);
    },
    glow: (s) => s.gem(0.03, 0x9accff, [0, 0.27, 0.165], [1, 1.4, 0.5], undefined, 3).gem(0.024, 0x9accff, [-0.06, 0.66, -0.21], 1, undefined, 3),
  },
  engineer: {
    paint: (s) => {
      s.add(new THREE.CylinderGeometry(0.245, 0.245, 0.018, 18), 0x2a2420, [0, 0.24, -0.02]).rod(0.165, 0.155, 0.22, 0x2a2420, [0, 0.35, -0.02], [0, 0, 0], 16).ring(0.162, 0.018, 0xa0582a, [0, 0.265, -0.02], [Math.PI / 2, 0, 0]);
      for (const x of [-1, 1]) s.rod(0.045, 0.045, 0.045, GOLD, [x * 0.06, 0.285, 0.145], [Math.PI / 2, 0, 0], 12);
      s.ring(0.05, 0.012, GOLD, [0.15, 0.36, 0.03], [0, Math.PI / 2, 0]).rod(0.012, 0.012, 0.2, GOLD, [-0.14, 0.44, -0.02], [0, 0, 0], 6);
    },
    glow: (s) => s.ball(0.032, 0x7affe0, [0.06, 0.285, 0.165], [1, 1, 0.3], 2, 8).ball(0.032, 0x7affe0, [-0.06, 0.285, 0.165], [1, 1, 0.3], 2, 8),
  },
  void: {
    paint: (s) => {
      s.ring(0.17, 0.02, 0x1c1424, [0, 0.21, -0.01], [Math.PI / 2, 0, 0]);
      for (const x of [-1, 1]) s.tube([[x * 0.13, 0.22, 0.03], [x * 0.25, 0.33, 0], [x * 0.24, 0.5, 0.03], [x * 0.15, 0.62, 0.1]], 0.024, 0x1c1424, 6);
      for (let i = 0; i < 5; i++) s.rod(0, 0.018, 0.12, 0x1c1424, [(i - 2) * 0.055, 0.28, 0.14 - Math.abs(i - 2) * 0.02], [0.15, 0, (i - 2) * -0.12], 4);
    },
    glow: (s) => s.ball(0.026, 0xb060ff, [0, 0.45, 0.02], 1, 3.4, 8).ring(0.055, 0.007, 0xb060ff, [0, 0.45, 0.02], [0.5, 0, 0], 2.6),
  },
  bastion: {
    paint: (s, l) => {
      s.add(new THREE.SphereGeometry(0.183, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), STEEL, [0, 0.15, -0.01]).ring(0.183, 0.016, GOLD, [0, 0.155, -0.01], [Math.PI / 2, 0, 0]).box([0.03, 0.15, 0.02], GOLD, [0, 0.12, 0.178]);
      s.box([0.03, 0.15, 0.32], l.color, [0, 0.38, -0.06], [-0.25, 0, 0]);
      for (const x of [-1, 1]) for (let i = 0; i < 4; i++) s.box([0.012, 0.055, 0.17 - i * 0.022], 0xf0ece0, [x * (0.19 + i * 0.012), 0.2 + i * 0.048, -0.06 - i * 0.018], [0.5 + i * 0.13, x * 0.2, 0]);
    },
  },
  phantom: {
    paint: (s, l) => {
      s.add(new THREE.ConeGeometry(0.33, 0.17, 18, 1, true), 0xb89a60, [0, 0.31, -0.01]).ring(0.325, 0.01, l.color, [0, 0.228, -0.01], [Math.PI / 2, 0, 0], 1, 24);
      s.ball(0.12, 0xf0ece4, [0, 0.11, 0.075], [0.85, 1.15, 0.7]).box([0.045, 0.012, 0.01], 0xc82a3a, [0, 0.055, 0.16]);
      for (const x of [-1, 1]) s.cloth(0.045, 0.42, 0.05, l.color, [x * 0.2, 0.22, -0.13], [0.35, 0, x * 0.1]);
    },
    glow: (s) => s.box([0.05, 0.014, 0.01], 0x5dffd9, [0.045, 0.135, 0.155], [0, 0, 0.2], 3).box([0.05, 0.014, 0.01], 0x5dffd9, [-0.045, 0.135, 0.155], [0, 0, -0.2], 3),
  },
  tempo: {
    paint: (s, l) => {
      s.ring(0.172, 0.02, l.color, [0, 0.19, -0.01], [Math.PI / 2 - 0.1, 0, 0]);
      for (let i = 0; i < 5; i++) s.add(new THREE.SphereGeometry(0.035, 6, 5), i % 2 ? l.trim : 0xf0ece0, [(i - 2) * 0.035, 0.3 - Math.abs(i - 2) * 0.02, -0.2 - i * 0.012], [-0.9, 0, (i - 2) * 0.22], [0.8, 4.4, 0.25]);
      s.cloth(0.08, 0.7, 0.1, l.color, [0.05, 0.06, -0.19], [0.42, 0, 0.1]).cloth(0.08, 0.56, -0.08, l.color, [-0.06, 0.06, -0.19], [0.34, 0, -0.12]);
    },
    glow: (s) => s.box([0.17, 0.01, 0.01], 0xe8ff6a, [0, 0.205, 0.17], [0, 0, 0], 3),
  },
  seismic: {
    paint: (s) => {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        s.gem(0.055, i % 2 ? 0x7a7c86 : 0x5c5e68, [Math.sin(a) * 0.155, 0.235 + (i % 3) * 0.025, Math.cos(a) * 0.155 - 0.01], [0.8, 1.9 + (i % 2) * 0.7, 0.8], [Math.cos(a) * 0.25, a, -Math.sin(a) * 0.25]);
      }
    },
    glow: (s) => s.gem(0.04, 0xe8f0ff, [0, 0.27, 0.16], [0.7, 1.7, 0.7], undefined, 2.4),
  },
  wildcaller: {
    paint: (s) => {
      for (let i = 0; i < 11; i++) s.ball(0.045, i % 3 ? 0x3f8a3a : 0x7ab04a, [Math.sin((i / 11) * Math.PI * 2) * 0.17, 0.21, Math.cos((i / 11) * Math.PI * 2) * 0.17 - 0.01], [1, 0.45, 0.8], 1, 6);
      for (const x of [-1, 1]) {
        s.tube([[x * 0.09, 0.24, 0], [x * 0.2, 0.4, -0.05], [x * 0.29, 0.56, 0], [x * 0.26, 0.7, 0.07]], 0.016, 0xa08558, 5);
        s.tube([[x * 0.2, 0.4, -0.05], [x * 0.21, 0.5, 0.06], [x * 0.17, 0.57, 0.11]], 0.012, 0xa08558, 5).tube([[x * 0.28, 0.54, 0], [x * 0.37, 0.63, -0.02], [x * 0.38, 0.72, 0.02]], 0.011, 0xa08558, 5);
      }
    },
    glow: (s) => s.ball(0.02, 0x8affa0, [0.26, 0.71, 0.07], 1, 3, 6).ball(0.02, 0x8affa0, [-0.26, 0.71, 0.07], 1, 3, 6),
  },
};

type Cut = 'robe' | 'plate' | 'ranger';
const CUTS: Record<string, Cut> = { elemental: 'robe', psychic: 'robe', arcane: 'robe', void: 'robe', engineer: 'ranger', phantom: 'ranger', tempo: 'ranger', wildcaller: 'ranger', bastion: 'plate', seismic: 'plate' };

/** Shoulders and chest, about the torso joint (arms hang from x ±0.27, y 0.48). */
function mantle(s: Sculpt, l: Livery, cut: Cut, master: boolean): void {
  const dark = shade(l.color, 0.6);
  if (cut === 'robe') {
    s.add(new THREE.CylinderGeometry(0.15, 0.36, 0.2, 18, 2, true), l.color, [0, 0.5, -0.01], [0, 0, 0], [1, 1, 0.78]).add(new THREE.TorusGeometry(0.355, 0.014, 6, 26), l.trim, [0, 0.4, -0.01], [Math.PI / 2, 0, 0], [1, 0.78, 1]);
    s.add(new THREE.CylinderGeometry(0.2, 0.13, 0.17, 14, 1, true, Math.PI * 0.22, Math.PI * 1.56), dark, [0, 0.64, -0.02], [0, 0, 0]);
  } else if (cut === 'plate') {
    for (const x of [-1, 1]) {
      for (let i = 0; i < 3; i++) s.add(new THREE.SphereGeometry(0.16 - i * 0.018, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5), i % 2 ? l.color : STEEL, [x * (0.3 + i * 0.035), 0.5 - i * 0.05, 0], [0, 0, x * -0.45], [1.05, 0.8, 1.05]);
      s.rod(0, 0.025, 0.12, GOLD, [x * 0.35, 0.66, 0], [0, 0, x * -0.35], 5);
    }
    s.box([0.3, 0.05, 0.04], GOLD, [0, 0.5, 0.17]).box([0.24, 0.2, 0.03], l.color, [0, 0.37, 0.185]);
  } else {
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2;
      s.ball(0.075, i % 2 ? 0x6a5640 : 0x86705a, [Math.sin(a) * 0.23, 0.53 - Math.abs(Math.sin(a)) * 0.02, Math.cos(a) * 0.15 - 0.01], [1, 0.75, 1], 1, 6);
    }
    // A strap across the chest, with a buckle and a cape clasp in the faction's colour.
    s.box([0.06, 0.56, 0.02], LEATHER, [0, 0.29, 0.178], [0, 0, 0.75]).box([0.07, 0.07, 0.03], GOLD, [0.03, 0.3, 0.185], [0, 0, 0.75]).cloth(0.2, 0.3, 0.05, l.color, [-0.27, 0.53, 0.09], [0, -0.35, 0.05]);
  }
  if (master) {
    // Grandmasters wear a stole to the waist and a ring of office.
    for (const x of [-1, 1]) s.box([0.075, 0.52, 0.012], l.trim, [x * 0.1, 0.3, 0.192]).box([0.05, 0.05, 0.016], l.color, [x * 0.1, 0.12, 0.194], [0, 0, 0.78]);
    s.add(new THREE.TorusGeometry(0.13, 0.013, 6, 22), GOLD, [0, 0.46, 0.19], [-0.12, 0, 0], [1, 0.85, 1]).gem(0.045, GOLD, [0, 0.34, 0.215], [1, 1.2, 0.5]);
  }
}

/** A tabard front and back, tassets, and things on the belt; about the hip joint. */
function skirts(s: Sculpt, l: Livery, cut: Cut): void {
  const h = cut === 'robe' ? 0.62 : cut === 'plate' ? 0.4 : 0.46;
  const w = cut === 'robe' ? 0.3 : 0.24;
  for (const z of [1, -1]) {
    s.cloth(w, h, z * 0.03, l.color, [0, 0.03, z * 0.165], [z * -0.1, 0, 0], 0.85).cloth(w * 0.24, h * 0.92, z * 0.03, l.trim, [0, 0.025, z * 0.174], [z * -0.1, 0, 0]);
  }
  s.add(new THREE.TorusGeometry(0.2, 0.028, 6, 18), LEATHER, [0, 0.05, 0.015], [Math.PI / 2, 0, 0], [1, 0.86, 1]).box([0.08, 0.075, 0.03], GOLD, [0, 0.05, 0.2]);
  if (cut === 'plate') for (const x of [-1, 1]) for (let i = 0; i < 2; i++) s.box([0.03, 0.15, 0.2 - i * 0.03], i ? l.color : STEEL, [x * (0.2 + i * 0.03), -0.04 - i * 0.11, 0], [0, 0, x * 0.22]);
  else s.box([0.05, 0.1, 0.1], LEATHER, [0.215, -0.02, 0.04]).rod(0.025, 0.03, 0.1, 0x6a9ac0, [-0.215, -0.01, 0.06], [0, 0, 0], 7);
  if (cut === 'robe') for (const x of [-1, 1]) s.cloth(0.24, h * 0.9, 0.02, shade(l.color, 0.6), [x * 0.2, 0.02, 0], [0, x * Math.PI / 2, x * 0.12]);
}

export function dressFighter(r: Rig, discipline: string, realm: string, master: boolean): Garb {
  const l = liveryOf(realm);
  const g = new Garb();
  const cut = CUTS[discipline] ?? 'ranger';
  const hat = HEADS[discipline];
  if (hat?.paint) g.hang(r.head, painted(shape(`hat-${discipline}-${l.id}`, (s) => hat.paint!(s, l))));
  if (hat?.glow) g.hang(r.head, shining(shape(`hat-${discipline}-glow`, hat.glow)));
  g.hang(r.torso, painted(shape(`mantle-${cut}-${l.id}-${master}`, (s) => mantle(s, l, cut, master))));
  g.hang(r.body, painted(shape(`skirt-${cut}-${l.id}`, (s) => skirts(s, l, cut))));
  return g;
}

// ------------------------------------------------------------------ townsfolk

/**
 * The townsfolk models have big heads: about the head joint the skull is centred near y 0.42 and
 * is 0.46 in radius. Those that already wear a hat, hood or helmet keep it.
 */
const BARE = new Set(['elf_mage', 'elf_rogue', 'halfelf_knight', 'halfelf_rogue', 'dwarf_knight', 'orc_barbarian', 'orc_knight', 'troll_barbarian', 'deepfolk_barbarian', 'deepfolk_rogue']);

type Wear = (s: Sculpt, l: Livery) => void;
export const CAPS: Record<string, Wear> = {
  circlet: (s, l) => {
    s.ring(0.475, 0.028, GOLD, [0, 0.62, 0], [Math.PI / 2 - 0.12, 0, 0], 1, 26).gem(0.075, l.color, [0, 0.66, 0.48], [0.8, 1.3, 0.5]);
    for (const x of [-1, 1]) s.ball(0.07, 0x6ab05a, [x * 0.4, 0.68, 0.24], [1.6, 0.5, 0.8], 1, 6).ball(0.06, 0xf0ece0, [x * 0.44, 0.72, 0.1], 1, 1, 6);
  },
  flowers: (s, l) => {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      s.ball(0.085, i % 3 === 0 ? 0x4a8a3a : i % 3 === 1 ? 0xf0c0d0 : l.trim, [Math.sin(a) * 0.45, 0.7 + (i % 2) * 0.04, Math.cos(a) * 0.45], [1, 0.7, 1], 1, 6);
    }
  },
  feather: (s, l) => {
    s.add(new THREE.CylinderGeometry(0.62, 0.66, 0.05, 18), LEATHER, [0, 0.74, 0], [-0.06, 0, 0.1]).rod(0.36, 0.44, 0.26, LEATHER, [0, 0.87, 0], [-0.06, 0, 0.1], 14).ring(0.435, 0.035, l.color, [0, 0.79, 0], [Math.PI / 2 - 0.06, 0.1, 0]);
    s.add(new THREE.SphereGeometry(0.08, 6, 5), l.trim, [0.42, 1.08, -0.14], [-0.6, 0, -0.3], [0.8, 4.6, 0.3]);
  },
  horned: (s) => {
    s.add(new THREE.SphereGeometry(0.5, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.5), 0x5a5e68, [0, 0.52, 0], [0, 0, 0], [1.17, 1.62, 1.17]).ring(0.585, 0.045, 0x8a6a3a, [0, 0.54, 0], [Math.PI / 2, 0, 0], 1, 22);
    for (const x of [-1, 1]) s.tube([[x * 0.44, 0.7, 0], [x * 0.7, 0.8, 0], [x * 0.8, 1.02, 0.04], [x * 0.72, 1.22, 0.1]], 0.07, 0xe8dcc0, 7);
  },
  miner: (s) => s.add(new THREE.SphereGeometry(0.5, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.5), 0xb8862a, [0, 0.54, 0], [0, 0, 0], [1.08, 1.4, 1.08]).add(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 18), 0xb8862a, [0, 0.56, 0.05]).rod(0.13, 0.13, 0.13, 0x3a3e46, [0, 0.8, 0.5], [Math.PI / 2, 0, 0], 10),
  bandana: (s, l) => s.add(new THREE.SphereGeometry(0.49, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.45), l.color, [0, 0.5, 0], [-0.18, 0, 0], [1.16, 1.55, 1.16]).cloth(0.2, 0.5, 0.08, l.color, [0.1, 0.62, -0.46], [0.35, 0, 0.15]).cloth(0.18, 0.42, 0.08, l.color, [-0.08, 0.62, -0.46], [0.3, 0, -0.2]),
};
const CAP_FOR: Record<string, string[]> = { elf: ['circlet', 'flowers', 'feather'], halfelf: ['feather', 'circlet', 'bandana'], dwarf: ['miner', 'horned'], orc: ['horned', 'bandana'], troll: ['bandana', 'flowers'], deepfolk: ['miner', 'bandana'] };

/** Worn on the chest joint: shoulders are near y 0.18, about 0.36 out; the back is at z -0.3. */
export const COATS: Record<string, Wear> = {
  cloak: (s, l) => {
    s.add(new THREE.CylinderGeometry(0.22, 0.52, 0.3, 18, 2, true), l.color, [0, 0.13, 0], [0, 0, 0], [1, 1, 0.85]).add(new THREE.TorusGeometry(0.515, 0.026, 6, 28), l.trim, [0, -0.01, 0], [Math.PI / 2, 0, 0], [1, 0.85, 1]);
    s.ball(0.055, GOLD, [0, 0.2, 0.32], [1, 1, 0.6], 1, 8).cloth(0.78, 0.95, -0.14, shade(l.color, 0.75), [0, 0.02, -0.4], [0.12, 0, 0], 0.72);
  },
  scarf: (s, l) => {
    s.ring(0.25, 0.1, l.color, [0, 0.24, 0.02], [Math.PI / 2, 0, 0], 1, 16).cloth(0.2, 0.62, 0.05, l.color, [0.14, 0.2, 0.36], [-0.12, 0, 0.12]).cloth(0.2, 0.08, 0, l.trim, [0.08, -0.32, 0.44], [-0.12, 0, 0.12]);
  },
  pack: (s, l) => {
    s.box([0.52, 0.56, 0.28], LEATHER, [0, -0.05, -0.48]).box([0.56, 0.2, 0.32], shade(LEATHER, 1.3), [0, 0.2, -0.48]).rod(0.1, 0.1, 0.66, l.color, [0, 0.4, -0.48], [0, 0, Math.PI / 2], 9);
    for (const x of [-1, 1]) s.box([0.07, 0.5, 0.03], LEATHER, [x * 0.22, 0.02, 0.335], [0.05, 0, 0]).box([0.09, 0.09, 0.04], GOLD, [x * 0.22, 0.02, 0.35]);
    s.rod(0.05, 0.05, 0.5, 0xe8dcc0, [0.32, 0.12, -0.46], [0, 0, 0.12], 7);
  },
  robe: (s, l) => {
    s.add(new THREE.CylinderGeometry(0.2, 0.44, 0.2, 18, 1, true), l.trim, [0, 0.19, 0], [0, 0, 0], [1, 1, 0.85]);
    for (const x of [-1, 1]) s.cloth(0.15, 0.85, 0.03, l.color, [x * 0.16, 0.16, 0.35], [-0.06, 0, 0]).box([0.1, 0.1, 0.02], GOLD, [x * 0.16, -0.52, 0.43], [0, 0, 0.78]);
    s.gem(0.07, 0x8ad8ff, [0, 0.05, 0.4], [0.8, 1.3, 0.5]).ring(0.2, 0.014, GOLD, [0, 0.17, 0.26], [1.1, 0, 0]);
  },
  pelt: (s, l) => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      s.ball(0.135, i % 2 ? 0x5a4634 : 0x7a644c, [Math.sin(a) * 0.38, 0.19 - Math.abs(Math.sin(a)) * 0.05, Math.cos(a) * 0.29], [1, 0.75, 1], 1, 6);
    }
    s.box([0.1, 0.85, 0.03], l.color, [0, -0.1, 0.36], [0, 0, 0.7]);
    for (let i = 0; i < 5; i++) s.rod(0, 0.032, 0.13, 0xf0e6cc, [(i - 2) * 0.09, 0.06 - (2 - Math.abs(i - 2)) * 0.035, 0.4], [Math.PI, 0, 0], 5);
  },
};
const COAT_FOR: Record<string, string> = {
  Courier: 'pack', 'Packet Runner': 'scarf', Cartographer: 'pack', Merchant: 'pack', Builder: 'scarf', Tinkerer: 'pack', Pilgrim: 'cloak', Scholar: 'robe',
  Archivist: 'robe', 'Data Weaver': 'robe', 'Signal Monk': 'robe', Musician: 'cloak', 'Glitch Hunter': 'cloak', Gardener: 'scarf',
};

/** Dress a townsperson's model (`body` is the model's name, such as "elf_mage"). */
export function dressCitizen(root: THREE.Object3D, body: string, race: string, trade: string, realm: string, id: number): Garb {
  const l = liveryOf(realm);
  const g = new Garb();
  const wear = (bone: THREE.Object3D, o: THREE.Object3D) => {
    fitTo(o, bone.name);
    g.hang(bone, o);
  };
  const head = root.getObjectByName('head');
  const chest = root.getObjectByName('chest');
  const caps = CAP_FOR[race];
  if (head && caps && BARE.has(body)) {
    const cap = trade === 'Gardener' && caps.includes('flowers') ? 'flowers' : caps[id % caps.length];
    wear(head, painted(shape(`cap-${cap}-${l.id}`, (s) => CAPS[cap](s, l))));
  }
  if (chest) {
    const wild = (race === 'orc' || race === 'troll') && id % 2 === 0;
    // Nothing is worn over wings.
    const flies = race === 'skyfolk';
    const usual = COAT_FOR[trade] ?? (id % 2 ? 'cloak' : 'scarf');
    const coat = wild ? 'pelt' : flies && (usual === 'cloak' || usual === 'pack') ? 'scarf' : usual;
    if (flies) wear(chest, wings(0.05, -0.36, 1.05));
    wear(chest, painted(shape(`coat-${coat}-${l.id}`, (s) => COATS[coat](s, l))));
    if (trade === 'Pilgrim' || trade === 'Glitch Hunter' || trade === 'Signal Monk') {
      const at: V3 = [0.46, -0.42, 0.12];
      wear(chest, shining(shape('hip-lantern', (s) => s.ball(0.085, 0xffd080, at, [1, 1.2, 1], 2.6, 8).ring(0.1, 0.014, GOLD, [at[0], at[1] + 0.1, at[2]], [Math.PI / 2, 0, 0]))));
    }
  }
  return g;
}
