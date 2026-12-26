/**
 * What the people of the towns wear for their trade: everyday clothes over the same bodies the
 * realms' citizens have. Cloth in `DYE` takes the colour each wearer was given.
 */
import * as THREE from 'three';
import { type Sculpt, shape } from '../drawing/shape';
import { type Worn, DYE } from './crowd';
import { CAPS, COATS } from './garb';

const LIVERY = { id: 'town', color: DYE, trim: 0xe4d8bc };
const LINEN = 0xd9ccb0;
const LEATHER = 0x5a3c26;
const STRAW = 0xc8a55c;
const WICKER = 0xa8793f;
const BRASS = 0xb98a3a;
const cloth = (k: number) => new THREE.Color(DYE).multiplyScalar(k);

/** A sheet wrapped round the body: rings of (height, half width, half depth), from angle `a0` to `a1` (0 is the front). */
function wrap(s: Sculpt, color: THREE.ColorRepresentation, rings: readonly (readonly [number, number, number])[], a0 = -Math.PI, a1 = Math.PI, folds = 0): void {
  const across = 28;
  const g = new THREE.PlaneGeometry(1, 1, across, rings.length - 1);
  const p = g.attributes['position'];
  rings.forEach(([y, w, d], j) => {
    const loose = j / (rings.length - 1);
    for (let i = 0; i <= across; i++) {
      const a = a0 + ((a1 - a0) * i) / across;
      const k = 1 + folds * loose * Math.cos(a * 9);
      p.setXYZ(j * (across + 1) + i, Math.sin(a) * w * k, y, Math.cos(a) * d * k);
    }
  });
  g.computeVertexNormals();
  s.add(g, color);
}

const PIECES = {
  /** On the hips: a long skirt with a hem, gathered at the waist. */
  skirt: (s: Sculpt) => {
    wrap(s, cloth(0.85), [[0.2, 0.37, 0.33], [0.05, 0.43, 0.41], [-0.25, 0.5, 0.52], [-0.55, 0.56, 0.6], [-0.8, 0.6, 0.65]], -Math.PI, Math.PI, 0.05);
    wrap(s, LIVERY.trim, [[-0.76, 0.6, 0.652], [-0.83, 0.612, 0.665]], -Math.PI, Math.PI, 0.05);
  },
  apron: (s: Sculpt) => {
    wrap(s, LINEN, [[0.2, 0.4, 0.37], [0.05, 0.47, 0.45], [-0.25, 0.545, 0.565], [-0.58, 0.61, 0.655]], -0.75, 0.75);
    s.box([0.2, 0.16, 0.02], new THREE.Color(LINEN).multiplyScalar(0.8), [0.1, -0.12, 0.525], [-0.35, 0.15, 0]);
  },
  /** A work apron of leather, with tools in its pocket. */
  hide: (s: Sculpt) => {
    wrap(s, 0x6e4a2c, [[0.2, 0.4, 0.36], [0, 0.45, 0.41], [-0.42, 0.52, 0.5]], -0.85, 0.85);
    s.box([0.26, 0.15, 0.04], LEATHER, [0, -0.05, 0.45], [-0.12, 0, 0]).rod(0.018, 0.018, 0.22, 0x8a6a40, [0.05, 0.05, 0.46], [0, 0, 0.1], 6).box([0.09, 0.05, 0.04], 0x8a8f98, [0.04, 0.16, 0.46], [0, 0, 0.1]).rod(0.014, 0.014, 0.18, 0x8a8f98, [-0.07, 0.05, 0.46], [0, 0, -0.08], 6);
  },
  belt: (s: Sculpt) => {
    wrap(s, LEATHER, [[0.21, 0.405, 0.36], [0.11, 0.415, 0.37]]);
    s.box([0.13, 0.12, 0.03], BRASS, [0, 0.16, 0.38]).box([0.07, 0.06, 0.035], LEATHER, [0, 0.16, 0.385]);
    s.ball(0.095, 0x7a5634, [0.33, 0.03, 0.22], [0.9, 1.15, 0.8], 1, 9).ring(0.05, 0.014, BRASS, [0.33, 0.12, 0.22], [Math.PI / 2, 0, 0], 1, 10);
  },
  /** On the chest. */
  bib: (s: Sculpt) => {
    s.cloth(0.44, 0.5, 0.05, LINEN, [0, 0.14, 0.36], [-0.05, 0, 0], 1.25);
    for (const x of [-1, 1]) s.box([0.06, 0.26, 0.02], LINEN, [x * 0.19, 0.22, 0.28], [-0.75, 0, 0]);
  },
  vest: (s: Sculpt) => {
    // Open at the front, with a turned collar and buttons down one side.
    wrap(s, cloth(0.7), [[0.24, 0.27, 0.23], [0.16, 0.4, 0.31], [-0.05, 0.44, 0.36], [-0.3, 0.42, 0.36], [-0.46, 0.44, 0.38]], 0.3, Math.PI * 2 - 0.3);
    wrap(s, LIVERY.trim, [[0.31, 0.24, 0.24], [0.22, 0.3, 0.29]], 0.45, Math.PI * 2 - 0.45);
    for (let i = 0; i < 4; i++) s.ball(0.024, BRASS, [0.16, 0.05 - i * 0.13, 0.36], [1, 1, 0.5], 1, 7);
  },
  shawl: (s: Sculpt) => {
    wrap(s, cloth(1), [[0.27, 0.22, 0.2], [0.17, 0.42, 0.33], [0.02, 0.53, 0.42], [-0.12, 0.55, 0.45]], -Math.PI, Math.PI, 0.03);
    wrap(s, LIVERY.trim, [[-0.11, 0.553, 0.453], [-0.16, 0.56, 0.46]], -Math.PI, Math.PI, 0.03);
    s.ball(0.045, BRASS, [0, 0.16, 0.34], [1, 1, 0.5], 1, 8);
  },
  satchel: (s: Sculpt) => {
    s.box([0.07, 0.95, 0.02], LEATHER, [0, -0.08, 0.37], [-0.04, 0, 0.72]).box([0.07, 0.95, 0.02], LEATHER, [0, -0.08, -0.33], [0.04, 0, -0.72]);
    s.box([0.13, 0.28, 0.34], 0x74502e, [0.47, -0.5, 0.02]).box([0.15, 0.15, 0.36], LEATHER, [0.475, -0.42, 0.02]).box([0.02, 0.06, 0.06], BRASS, [0.555, -0.48, 0.02]);
  },
  /** On the head. */
  straw: (s: Sculpt) => {
    s.add(new THREE.CylinderGeometry(0.42, 0.82, 0.12, 26, 1, true), STRAW, [0, 0.68, 0], [-0.07, 0, 0]).rod(0.33, 0.45, 0.26, STRAW, [0, 0.84, 0.01], [-0.07, 0, 0], 18).ring(0.45, 0.035, DYE, [0, 0.75, 0.01], [Math.PI / 2 - 0.07, 0, 0], 1, 24).ring(0.815, 0.018, new THREE.Color(STRAW).multiplyScalar(0.7), [0, 0.62, 0], [Math.PI / 2 - 0.07, 0, 0], 1, 30);
  },
  kerchief: (s: Sculpt) => {
    s.add(new THREE.SphereGeometry(0.53, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.47), DYE, [0, 0.45, -0.03], [-0.25, 0, 0], [1.16, 1.5, 1.2]).cloth(0.42, 0.36, -0.06, cloth(0.85), [0, 0.4, -0.52], [0.22, 0, 0], 0.4).ball(0.06, cloth(0.7), [0, 0.36, -0.55], [1.5, 1, 0.8], 1, 7);
  },
  cap: (s: Sculpt) => {
    s.add(new THREE.SphereGeometry(0.52, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.5), cloth(0.8), [0.03, 0.62, -0.02], [-0.1, 0, -0.12], [1.22, 1.02, 1.2]).ring(0.585, 0.05, cloth(0.6), [0, 0.63, 0], [Math.PI / 2 - 0.1, 0, 0], 1, 24).ball(0.05, cloth(0.6), [0.09, 1.15, -0.06], 1, 1, 7);
  },
  /** Held against the hip. */
  basket: (s: Sculpt) => {
    const rim = new THREE.Color(WICKER).multiplyScalar(0.75);
    const x = -0.58;
    s.rod(0.26, 0.19, 0.24, WICKER, [x, 0.12, 0.08], [0, 0, 0], 14).ring(0.26, 0.03, rim, [x, 0.24, 0.08], [Math.PI / 2, 0, 0], 1, 16).ring(0.24, 0.022, rim, [x, 0.25, 0.08], [0, 0, 0], 1, 18);
    for (let i = 0; i < 6; i++) s.ball(0.08, [0xb03a28, 0xd0a040, 0x6a9a3a][i % 3], [x + Math.sin(i * 1.1) * 0.13, 0.25 + (i % 2) * 0.03, 0.08 + Math.cos(i * 1.1) * 0.13], 1, 1, 7);
  },
  /** In the hand, whose bone points down the arm: what hangs from it is upside down here. */
  bucket: (s: Sculpt) => {
    const iron = 0x6a6e76;
    s.rod(0.15, 0.19, 0.27, 0x7a5a38, [0, 0.46, 0], [0, 0, 0], 12).ring(0.185, 0.018, iron, [0, 0.37, 0], [Math.PI / 2, 0, 0], 1, 14).ring(0.17, 0.018, iron, [0, 0.54, 0], [Math.PI / 2, 0, 0], 1, 14).ring(0.18, 0.012, iron, [0, 0.31, 0], [0, 0, 0], 1, 16).rod(0.165, 0.165, 0.02, 0x5a90a8, [0, 0.33, 0], [0, 0, 0], 12);
  },
} satisfies Record<string, (s: Sculpt) => void>;
type Piece = keyof typeof PIECES;

const ON: Record<Piece, string> = {
  skirt: 'hips', apron: 'hips', hide: 'hips', belt: 'hips', bib: 'chest', vest: 'chest', shawl: 'chest', satchel: 'chest',
  straw: 'head', kerchief: 'head', cap: 'head', basket: 'hips', bucket: 'handl',
};
const sewn = (p: Piece): Worn => ({ bone: ON[p], shape: shape(`town-${p}`, PIECES[p]), skirt: p === 'skirt' || p === 'apron' || p === 'hide' });
/** Something the citizens wear too, in the wearer's own colour. */
const coat = (c: string): Worn => ({ bone: 'chest', shape: shape(`town-coat-${c}`, (s) => COATS[c](s, LIVERY)) });
const hat = (c: string): Worn => ({ bone: 'head', shape: shape(`town-cap-${c}`, (s) => CAPS[c](s, LIVERY)) });

export interface Trade {
  name: string;
  body: string;
  wears: () => Worn[];
  /** In a long skirt one takes shorter steps. */
  short?: boolean;
}

/** Who one meets in a street. */
export const TRADES: readonly Trade[] = [
  { name: 'farmer', body: 'halfelf_rogue', wears: () => [sewn('straw'), sewn('vest'), sewn('belt'), sewn('basket')] },
  { name: 'cook', body: 'elf_mage', short: true, wears: () => [sewn('kerchief'), sewn('skirt'), sewn('apron'), sewn('bib')] },
  { name: 'smith', body: 'dwarf_barbarian', wears: () => [sewn('hide'), sewn('belt')] },
  { name: 'gossip', body: 'elf_mage', short: true, wears: () => [sewn('skirt'), sewn('shawl'), hat('flowers')] },
  { name: 'carrier', body: 'human_barbarian', wears: () => [sewn('vest'), sewn('belt'), sewn('bucket')] },
  { name: 'pedlar', body: 'human_rogue', wears: () => [coat('pack'), sewn('belt')] },
  { name: 'clerk', body: 'human_mage', wears: () => [sewn('satchel'), coat('robe')] },
  { name: 'minstrel', body: 'elf_rogue', wears: () => [hat('feather'), coat('cloak'), sewn('belt')] },
  { name: 'mason', body: 'dwarf_knight', wears: () => [sewn('cap'), sewn('hide'), sewn('vest')] },
  { name: 'hand', body: 'halfelf_knight', wears: () => [sewn('cap'), sewn('belt'), sewn('satchel')] },
  { name: 'watchman', body: 'human_knight', wears: () => [coat('cloak'), sewn('belt')] },
];
