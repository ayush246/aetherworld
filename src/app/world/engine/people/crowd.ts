/**
 * Crowds. The people of the realms each carry a skeleton that is posed every frame, which is right
 * for somebody with a life of their own but far too dear for a street full of passers-by. Here the
 * same bodies, in the same style of clothes, take their poses from a texture in which the steps of
 * every clip have been written down beforehand: everybody of one look is one instanced draw, and
 * the graphics card does the walking.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from '../drawing/shape';
import { fitTo } from './proportions';
import { BODY_SCALE, bodyNamed, clipNamed, type RisenClip } from './risen';

/** Clothes: a shape in the space of the bone it hangs on (as in garb.ts). */
export interface Worn {
  bone: string;
  shape: THREE.BufferGeometry;
  /** A skirt: below the hips it goes with whichever leg is nearer. */
  skirt?: boolean;
}

/** Cloth painted in this (or a darker shade of it) takes the wearer's own colour. */
export const DYE = 0xff00ff;

/** Poses written down for each second of a clip. */
const RATE = 40;
const CLIPS = ['Idle_B', 'Walking_A', 'Interact', 'Cheer', 'Idle'] as const satisfies readonly RisenClip[];
export type Pose = (typeof CLIPS)[number];

interface Poses {
  tex: THREE.DataTexture;
  rows: Map<Pose, { from: number; count: number; long: number }>;
}
interface Look {
  geo: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  poses: Poses;
}

const written = new Map<string, Poses>();
const looks = new Map<string, Look | null>();
const _m = new THREE.Matrix4();

/** Write down every clip as this body goes through it: a row for each pose, three texels for each bone. */
function write(name: string, skin: THREE.SkinnedMesh, root: THREE.Object3D): Poses {
  const had = written.get(name);
  if (had) return had;
  const { bones, boneInverses } = skin.skeleton;
  const rows: Poses['rows'] = new Map();
  let total = 0;
  for (const c of CLIPS) {
    const clip = clipNamed(c);
    if (!clip) continue;
    const count = Math.max(1, Math.round(clip.duration * RATE));
    rows.set(c, { from: total, count, long: clip.duration });
    total += count;
  }
  const data = new Float32Array(total * bones.length * 12);
  const mixer = new THREE.AnimationMixer(root);
  let o = 0;
  for (const [c, { count, long }] of rows) {
    mixer.stopAllAction();
    mixer.clipAction(clipNamed(c)!).reset().play();
    for (let f = 0; f < count; f++) {
      mixer.setTime((f / count) * long);
      root.updateMatrixWorld(true);
      for (let b = 0; b < bones.length; b++) {
        const e = _m.multiplyMatrices(bones[b].matrixWorld, boneInverses[b]).elements;
        for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) data[o++] = e[k * 4 + r];
      }
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  const tex = new THREE.DataTexture(data, bones.length * 3, total, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  const poses = { tex, rows };
  written.set(name, poses);
  return poses;
}

/** Colour, and what it is: 0 the body's own picture, 1 paint, 2 cloth in the wearer's colour. */
function paintOf(colors: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(colors.count * 4);
  for (let i = 0; i < colors.count; i++) {
    const [r, g, b] = [colors.getX(i), colors.getY(i), colors.getZ(i)];
    if (g < 1e-3 && r > 0.02 && Math.abs(r - b) < 1e-3) out.set([r, r, r, 2], i * 4);
    else out.set([r, g, b, 1], i * 4);
  }
  return out;
}

/** The body and everything worn, as one skinned shape. */
function sew(skin: THREE.SkinnedMesh, root: THREE.Object3D, clothes: readonly Worn[]): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const { bones } = skin.skeleton;
  const g = skin.geometry;
  const n = g.attributes['position'].count;
  const plain = (count: number, size: number, get: (i: number, k: number) => number) => {
    const a = new Float32Array(count * size);
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) a[i * size + k] = get(i, k);
    return new THREE.BufferAttribute(a, size);
  };
  const body = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['skinIndex', 4], ['skinWeight', 4]] as const) {
    const from = g.attributes[name];
    body.setAttribute(name, plain(n, size, (i, k) => from.getComponent(i, k)));
  }
  body.setAttribute('paint', plain(n, 4, (_, k) => (k === 3 ? 0 : 1)));
  body.setIndex(g.index ? [...g.index.array] : [...Array(n).keys()]);
  const all = [body];
  const [left, right] = ['upperlegl', 'upperlegr'].map((b) => bones.findIndex((x) => x.name === b));
  const at = new THREE.Vector3();
  for (const { bone, shape, skirt } of clothes) {
    const b = bones.findIndex((x) => x.name === bone);
    if (b < 0) continue;
    const seat = new THREE.Object3D();
    fitTo(seat, bone);
    seat.updateMatrix();
    const w = shape.clone().applyMatrix4(_m.multiplyMatrices(bones[b].matrixWorld, seat.matrix));
    const count = w.attributes['position'].count;
    const piece = new THREE.BufferGeometry();
    piece.setAttribute('position', w.attributes['position']);
    piece.setAttribute('normal', w.attributes['normal']);
    piece.setAttribute('uv', plain(count, 2, () => 0));
    const index = new Float32Array(count * 4);
    const weight = new Float32Array(count * 4);
    const waist = at.setFromMatrixPosition(bones[b].matrixWorld).y;
    for (let i = 0; i < count; i++) {
      const y = w.attributes['position'].getY(i);
      const x = w.attributes['position'].getX(i);
      const down = skirt ? Math.min(0.5, Math.max(0, (waist + 0.02 - y) / 0.7)) : 0;
      // (+x is the left.)
      const side = Math.min(1, Math.max(0, 0.5 + x / 0.3));
      index.set([b, Math.max(0, left), Math.max(0, right), 0], i * 4);
      weight.set([1 - down, down * side, down * (1 - side), 0], i * 4);
    }
    piece.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    piece.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    piece.setAttribute('paint', new THREE.BufferAttribute(paintOf(w.attributes['color']), 4));
    piece.setIndex(w.index ? [...w.index.array] : [...Array(count).keys()]);
    all.push(piece);
  }
  const out = mergeGeometries(all);
  out.userData['shared'] = true;
  return out;
}

const VERTEX_HEAD = `
attribute vec4 skinIndex;
attribute vec4 skinWeight;
/** The pose, the one before it, and how far from that one to this. */
attribute vec3 pose;
uniform highp sampler2D poses;
mat4 boneIn(float bone, int row) {
  int c = int(bone + 0.5) * 3;
  vec4 a = texelFetch(poses, ivec2(c, row), 0), b = texelFetch(poses, ivec2(c + 1, row), 0), d = texelFetch(poses, ivec2(c + 2, row), 0);
  return mat4(a.x, b.x, d.x, 0.0, a.y, b.y, d.y, 0.0, a.z, b.z, d.z, 0.0, a.w, b.w, d.w, 1.0);
}
mat4 bodyIn(int row) {
  return boneIn(skinIndex.x, row) * skinWeight.x + boneIn(skinIndex.y, row) * skinWeight.y + boneIn(skinIndex.z, row) * skinWeight.z + boneIn(skinIndex.w, row) * skinWeight.w;
}
mat4 stance() {
  mat4 now = bodyIn(int(pose.x + 0.5));
  if (pose.z > 0.99) return now;
  mat4 was = bodyIn(int(pose.y + 0.5));
  return was * (1.0 - pose.z) + now * pose.z;
}
`;

/** Teach a material to take the poses, and (for the lit one) the paint and the wearer's colour. */
function posed(mat: THREE.Material, tex: THREE.Texture, lit: boolean): void {
  mat.onBeforeCompile = (s) => {
    s.uniforms['poses'] = { value: tex };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}${lit ? 'attribute vec4 paint;\nattribute vec3 dye;\nvarying vec4 vWorn;\nvarying vec3 vDye;' : ''}`)
      .replace('#include <beginnormal_vertex>', `mat4 stand = stance();\n#include <beginnormal_vertex>\nobjectNormal = normalize(mat3(stand) * objectNormal);${lit ? '\nvWorn = paint;\nvDye = dye;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed = (${lit ? 'stand' : 'stance()'} * vec4(position, 1.0)).xyz;`);
    if (!lit) return;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vWorn;\nvarying vec3 vDye;').replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      if (vWorn.a > 1.5) diffuseColor.rgb = vWorn.rgb * vDye;
      else if (vWorn.a > 0.5) diffuseColor.rgb = vWorn.rgb;
      else {
        // The clothes in the picture are dyed too; skin, hair, leather and steel stay as they are.
        vec3 c = diffuseColor.rgb;
        float most = max(c.r, max(c.g, c.b)), least = min(c.r, min(c.g, c.b));
        float cool = clamp((max(c.g, c.b) - c.r) / max(most, 1e-4) * 5.0, 0.0, 1.0);
        float vivid = smoothstep(0.25, 0.45, (most - least) / max(most, 1e-4));
        diffuseColor.rgb = mix(c, vDye * (0.35 + 1.1 * most), cool * vivid);
      }`,
    );
  };
  mat.customProgramCacheKey = () => (lit ? 'crowd' : 'crowd-depth');
}

function look(key: string, body: string, clothes: () => readonly Worn[]): Look | null {
  let l = looks.get(key);
  if (l !== undefined) return l;
  l = null;
  const root = bodyNamed(body);
  let skin: THREE.SkinnedMesh | null = null;
  root?.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skin ??= o as THREE.SkinnedMesh;
  });
  if (root && skin && clipNamed('Walking_A')) {
    const s: THREE.SkinnedMesh = skin;
    // Sewn while the body stands at rest, before it is put through its paces.
    const geo = sew(s, root, clothes());
    const poses = write(body, s, root);
    const own = s.material as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({ map: own.map, color: own.color, roughness: Math.max(0.7, own.roughness), metalness: 0 });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    posed(mat, poses.tex, true);
    posed(depth, poses.tex, false);
    for (const m of [mat, depth]) m.userData['shared'] = true;
    l = { geo, mat, depth, poses };
  }
  looks.set(key, l);
  return l;
}

/** Everybody of one look, in one place. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly pose: THREE.InstancedBufferAttribute;
  private readonly rows: Poses['rows'];

  /** Null while the models are missing. `clothes` is only asked for the first time a look is wanted. */
  static of(key: string, body: string, clothes: () => readonly Worn[], dyes: readonly THREE.Color[]): Crowd | null {
    const l = dyes.length ? look(key, body, clothes) : null;
    return l && new Crowd(l, dyes);
  }

  private constructor(l: Look, dyes: readonly THREE.Color[]) {
    const n = dyes.length;
    // The shape is shared, what each wearer brings is not.
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(l.geo.attributes)) g.setAttribute(k, a);
    g.setIndex(l.geo.index);
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('pose', this.pose);
    const dye = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    dyes.forEach((c, i) => c.toArray(dye.array, i * 3));
    g.setAttribute('dye', dye);
    this.mesh = new THREE.InstancedMesh(g, l.mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = l.depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.rows = l.poses.rows;
  }

  /** Where in the picture of poses a clip is after going on for `t` seconds. */
  row(clip: Pose, t: number): number {
    const r = this.rows.get(clip) ?? this.rows.get('Walking_A')!;
    const k = (((t % r.long) + r.long) % r.long) / r.long;
    return r.from + Math.min(r.count - 1, Math.floor(k * r.count));
  }

  /** Stand somebody somewhere, `blend` of the way from pose `was` to pose `now`. */
  put(i: number, at: THREE.Matrix4, now: number, was: number, blend: number): void {
    this.mesh.setMatrixAt(i, at);
    this.pose.setXYZ(i, now, was, blend);
  }

  done(count: number): void {
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.pose.needsUpdate = true;
  }
}

/** The size of a body in the world, for somebody `s` times the ordinary. */
export const bodySize = (s: number): V3 => [BODY_SCALE * s, BODY_SCALE * s, BODY_SCALE * s];
