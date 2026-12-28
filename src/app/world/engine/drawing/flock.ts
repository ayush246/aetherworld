/**
 * Drawing thousands of things with a few dozen calls. Telling the graphics card to draw something
 * costs the processor the same however small it is, and here every belt, crate and wall was told
 * one by one: that, not the card, was what held the frame rate down.
 *
 * So once a frame all visible things of a plain make (solid colour, one of the textured surfaces,
 * leaves, or a glow) are gathered into flocks: things drawn alike, whatever their shape, colour or place.
 * Their shapes live side by side in one buffer; where each is and what it is made of goes into a
 * texture; and a whole flock is one call (`WEBGL_multi_draw`, instanced per shape). Nobody has to
 * ask for it, and nothing is kept from one frame to the next but the shapes, so things may come,
 * go, move and change colour as they like. Whatever doesn't fit is drawn by three.js as ever.
 */
import * as THREE from 'three';
import { leafShader, leafUniforms, leavesOf } from '../land/foliage';
import { place, placeAll } from './thrift';
import { finishOf, stackedSurfaces, surfaceFragment, surfaceVertex, wetness } from './surfaces';

/** Numbers about each thing: where it is (12), colour and roughness (4), glow and metalness (4), texture (4), and the rest (4 + 4 spare). */
const NUMBERS = 32;
const ACROSS = 2048;
/** Most things in one frame. */
const ROOM = 24576;
const PER_ROW = (ACROSS * 4) / NUMBERS;
const ORDER_ACROSS = 1024;
const ORDER_ROOM = ORDER_ACROSS * 128;
/** Larger swarms are drawn well enough by three.js: they are one call already. */
const SWARM = 4000;
/** Frames a shape must have been around for before it is worth a place in the buffer. */
const TRIED = 20;
/** Things smaller than this many pixels in radius are left out, and shadows sooner than what casts them. */
const SPECK = 1.5;
const SPECK_SHADE = 2.5;

type Family = 'plain' | 'surface' | 'glow' | 'leaves';

/** A shape's place in the shared buffer. */
interface Shape {
  start: number;
  /** Indices drawn now, and in all: things being built show only their first part. */
  count: number;
  full: number;
  firstVertex: number;
  vertices: number;
  versions: number;
  /** What the versions are of. */
  made: readonly { version: number }[];
  /** No longer there. */
  gone: boolean;
  x: number;
  y: number;
  z: number;
  r: number;
}

/** All things of one shape in a flock, this frame. */
interface Run {
  shape: Shape;
  slots: Int32Array;
  n: number;
}

/** What a material looks like this frame. */
class Recipe {
  frame = -1;
  signature = -1;
  /** What it is drawn like, or null if three.js must draw it. */
  key: string | null = null;
  family: Family = 'plain';
  /** Colour and roughness, glow and metalness, texture, flat · painted · opacity. */
  readonly numbers = new Float32Array(16);
}

/** What is remembered of a mesh, to notice changes. */
interface Seat {
  material: THREE.Material;
  recipe: Recipe;
  key: string;
  geometry: THREE.BufferGeometry;
  receive: boolean;
  order: number;
  mirrored: boolean;
  run: Run;
  shade: Run;
}

/** Where the members of a swarm (an InstancedMesh) stand in the world. */
interface Swarm {
  version: number;
  count: number;
  geometry: THREE.BufferGeometry;
  at: THREE.Matrix4;
  rows: Float32Array;
  balls: Float32Array;
  /** A ball round them all, and the radius of the largest. */
  round: THREE.Sphere;
  most: number;
}

type GL = WebGL2RenderingContext;
interface MultiDraw {
  multiDrawElementsWEBGL(mode: number, counts: Int32Array, co: number, type: number, starts: Int32Array, so: number, n: number): void;
  multiDrawElementsInstancedWEBGL(mode: number, counts: Int32Array, co: number, type: number, starts: Int32Array, so: number, copies: Int32Array, io: number, n: number): void;
  taught?: boolean;
}

/** Starts of a flock's shapes, with how many of each: how the extension is told to use instances. */
type Starts = Int32Array & { copies?: Int32Array };

const PARS = /* glsl */ `
#ifdef USE_BATCHING
  uniform highp sampler2D batchingTexture;
  uniform highp usampler2D batchingIdTexture;
  uniform int uFirst;
  int listed(int i) { return int(texelFetch(batchingIdTexture, ivec2(i % ${ORDER_ACROSS}, i / ${ORDER_ACROSS}), 0).r); }
  vec4 told(int slot, int k) { int j = slot * ${NUMBERS / 4} + k; return texelFetch(batchingTexture, ivec2(j % ${ACROSS}, j / ${ACROSS}), 0); }
#endif`;

const PLACE = /* glsl */ `
  int slot = listed(listed(uFirst + gl_DrawID) + gl_InstanceID);
  mat4 batchingMatrix = transpose(mat4(told(slot, 0), told(slot, 1), told(slot, 2), vec4(0.0, 0.0, 0.0, 1.0)));`;

const VARYINGS = /* glsl */ `
  flat varying vec4 vBase;
  flat varying vec4 vGlow;
  flat varying vec4 vTold;
  flat varying vec4 vFinish;`;

type Shader = THREE.WebGLProgramParametersWithUniforms;

function teach(s: Shader, family: Family, first: { value: number }): void {
  s.uniforms['uFirst'] = first;
  s.vertexShader = s.vertexShader.replace('#include <batching_pars_vertex>', PARS + VARYINGS).replace(
    '#include <batching_vertex>',
    `${PLACE}
    vBase = told(slot, 3);
    vGlow = told(slot, 4);
    vFinish = told(slot, 5);
    vTold = told(slot, 6);
    if (vTold.y < 0.5) vColor = vec4(1.0);`,
  );
  if (family === 'leaves') {
    Object.assign(s.uniforms, leafUniforms());
    // Leaves shine only where the sheet has some: `emissivemap_fragment` sees to that.
    leafShader(s, 'vec3 uSway;', 'root = (modelMatrix * batchingMatrix[3]).xz;\n    uSway = vFinish.xyz;');
  }
  let f = (family === 'surface' ? surfaceFragment(s.fragmentShader, true) : s.fragmentShader).replace('#include <common>', `#include <common>\n${VARYINGS}`).replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vBase.rgb, vTold.z );');
  if (family !== 'glow') {
    f = f
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vGlow.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vBase.a;')
      .replace('#include <metalnessmap_fragment>', THREE.ShaderChunk.metalnessmap_fragment.replace('float metalnessFactor = metalness;', 'float metalnessFactor = vGlow.a;'))
      .replace(
        '#include <normal_fragment_begin>',
        `float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
        vec3 normal = facingOf(vViewPosition, vNormal);
        vec3 nonPerturbedNormal = normal;`,
      )
      .replace(
        'void main() {',
        `vec3 facingOf(vec3 view, vec3 smoothed) {
          if (vTold.x > 0.5) return normalize(cross(dFdx(view), dFdy(view)));
          #ifdef DOUBLE_SIDED
            return normalize(smoothed) * (gl_FrontFacing ? 1.0 : -1.0);
          #else
            return normalize(smoothed);
          #endif
        }
        void main() {`,
      );
  }
  if (family === 'surface') {
    const { map, normal, means } = stackedSurfaces()!;
    Object.assign(s.uniforms, { tSurf: { value: map }, tSurfN: { value: normal }, uSurfMean: { value: means }, uWet: wetness });
    s.vertexShader = surfaceVertex(s.vertexShader);
  }
  s.fragmentShader = f;
}

/** Things drawn alike: one call. three.js takes it for a BatchedMesh, of which it is the bare bones. */
class Flock extends THREE.Mesh {
  readonly isBatchedMesh = true;
  readonly runs: Run[] = [];
  readonly byShape = new Map<Shape, Run>();
  readonly first = { value: 0 };
  _multiDrawStarts: Starts = new Int32Array(64);
  _multiDrawCounts = new Int32Array(64);
  _multiDrawCount = 0;
  readonly _colorsTexture = null;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    readonly _matricesTexture: THREE.DataTexture,
    readonly _indirectTexture: THREE.DataTexture,
    readonly mirrored: boolean,
    /** The frustum of the sun's shadow; flocks are either seen or cast shadows. */
    private readonly shade: { frustum: THREE.Frustum | null },
    private readonly casts: boolean,
  ) {
    super(geometry, material);
    this._multiDrawStarts.copies = new Int32Array(64);
    this.matrixAutoUpdate = this.matrixWorldAutoUpdate = false;
    this.castShadow = casts;
    this.raycast = () => undefined;
  }

  override intersectsFrustum(f: THREE.Frustum): boolean {
    return this._multiDrawCount > 0 && (f === this.shade.frustum) === this.casts;
  }

  runOf(shape: Shape): Run {
    let run = this.byShape.get(shape);
    if (!run) {
      this.byShape.set(shape, (run = { shape, slots: new Int32Array(8), n: 0 }));
      this.runs.push(run);
      if (this.runs.length > this._multiDrawCounts.length) {
        const n = this.runs.length * 2;
        this._multiDrawStarts = new Int32Array(n);
        this._multiDrawStarts.copies = new Int32Array(n);
        this._multiDrawCounts = new Int32Array(n);
      }
    }
    return run;
  }

  forget(shape: Shape): void {
    const run = this.byShape.get(shape);
    if (!run) return;
    this.byShape.delete(shape);
    this.runs.splice(this.runs.indexOf(run), 1);
  }
}

/** Gaps in a buffer, for things that come and go. */
class Space {
  private readonly gaps: { at: number; n: number }[];
  constructor(n: number) {
    this.gaps = [{ at: 0, n }];
  }
  take(n: number): number {
    const i = this.gaps.findIndex((g) => g.n >= n);
    if (i < 0) return -1;
    const g = this.gaps[i];
    const { at } = g;
    g.at += n;
    g.n -= n;
    if (!g.n) this.gaps.splice(i, 1);
    return at;
  }
  give(at: number, n: number): void {
    let i = this.gaps.findIndex((g) => g.at > at);
    if (i < 0) i = this.gaps.length;
    this.gaps.splice(i, 0, { at, n });
    for (const k of [i, i - 1]) {
      const [a, b] = [this.gaps[k], this.gaps[k + 1]];
      if (a && b?.at === a.at + a.n) {
        a.n += b.n;
        this.gaps.splice(k + 1, 1);
      }
    }
  }
}

const NAMES = ['position', 'normal', 'color', 'uv'] as const;
const partsOf = (g: THREE.BufferGeometry): { version: number }[] => [g.index, ...NAMES.map((n) => g.attributes[n] as THREE.BufferAttribute | undefined)].filter((a) => !!a);
const versionsOf = (g: THREE.BufferGeometry): number => {
  let v = 0;
  for (const a of partsOf(g)) v += a.version;
  return v;
};

/** The shapes of everything that has been in a flock, in one buffer. */
class Shapes {
  readonly geometry = new THREE.BufferGeometry();
  private readonly known = new WeakMap<THREE.BufferGeometry, Shape | number | null>();
  private readonly vertexSpace: Space;
  private readonly indexSpace: Space;
  /** Called when a shape is gone. */
  onGone: (s: Shape) => void = () => undefined;

  constructor(vertices: number, indices: number) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(vertices * 4), 4, true));
    g.setAttribute('color', new THREE.Float16BufferAttribute(new Float32Array(vertices * 4), 4));
    g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(vertices * 2), 2, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
    // Nobody may work this out from the buffer: it is huge, and mostly empty.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.vertexSpace = new Space(vertices);
    this.indexSpace = new Space(indices);
  }

  /** The place of a shape, or null while (or if ever) it has none. `now`: without waiting to see whether it stays. */
  of(g: THREE.BufferGeometry, now: boolean): Shape | null {
    const k = this.known.get(g);
    if (k === null) return null;
    if (typeof k === 'object') {
      if (k.versions === versionsOf(g)) return k;
      // It changes as it goes: not for us.
      this.drop(g, k);
      this.known.set(g, null);
      return null;
    }
    if (!now && !g.userData['shared'] && (k ?? 0) < TRIED) {
      this.known.set(g, (k ?? 0) + 1);
      return null;
    }
    const s = this.add(g);
    this.known.set(g, s);
    return s;
  }

  private drop(g: THREE.BufferGeometry, s: Shape): void {
    this.vertexSpace.give(s.firstVertex, s.vertices);
    this.indexSpace.give(s.start, s.full);
    this.known.delete(g);
    s.gone = true;
    this.onGone(s);
  }

  private add(g: THREE.BufferGeometry): Shape | null {
    const p = g.attributes['position'];
    if (p?.itemSize !== 3 || Object.keys(g.morphAttributes).length || g.drawRange.start) return null;
    const vertices = p.count;
    const count = g.index ? g.index.count : vertices;
    if (!count || vertices > 200_000) return null;
    const firstVertex = this.vertexSpace.take(vertices);
    if (firstVertex < 0) return null;
    const start = this.indexSpace.take(count);
    if (start < 0) {
      this.vertexSpace.give(firstVertex, vertices);
      return null;
    }
    const mine = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const n = g.attributes['normal'];
    const c = g.attributes['color'];
    const t = g.attributes['uv'];
    const [pos, nor, col, uv] = [mine['position'].array, mine['normal'].array, mine['color'].array, mine['uv'].array];
    for (let i = 0; i < vertices; i++) {
      const v = firstVertex + i;
      pos[v * 3] = p.getX(i);
      pos[v * 3 + 1] = p.getY(i);
      pos[v * 3 + 2] = p.getZ(i);
      if (t) {
        // Only leaves use these, and theirs lie within the sheet.
        uv[v * 2] = THREE.MathUtils.clamp(t.getX(i), 0, 1) * 65535;
        uv[v * 2 + 1] = THREE.MathUtils.clamp(t.getY(i), 0, 1) * 65535;
      }
      const l = n ? 32767 / (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) || 1) : 0;
      nor[v * 4] = n ? n.getX(i) * l : 0;
      nor[v * 4 + 1] = n ? n.getY(i) * l : 32767;
      nor[v * 4 + 2] = n ? n.getZ(i) * l : 0;
      col[v * 4] = c ? c.getX(i) : 1;
      col[v * 4 + 1] = c ? c.getY(i) : 1;
      col[v * 4 + 2] = c ? c.getZ(i) : 1;
      col[v * 4 + 3] = c?.itemSize === 4 ? c.getW(i) : 1;
    }
    const idx = this.geometry.index!;
    for (let i = 0; i < count; i++) idx.array[start + i] = firstVertex + (g.index ? g.index.getX(i) : i);
    for (const name of NAMES) {
      const a = mine[name];
      a.addUpdateRange(firstVertex * a.itemSize, vertices * a.itemSize);
      a.needsUpdate = true;
    }
    idx.addUpdateRange(start, count);
    idx.needsUpdate = true;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const { center, radius } = g.boundingSphere!;
    const s: Shape = { start, count, full: count, firstVertex, vertices, versions: versionsOf(g), made: partsOf(g), gone: false, x: center.x, y: center.y, z: center.z, r: radius };
    const gone = () => {
      g.removeEventListener('dispose', gone);
      if (this.known.get(g) === s) this.drop(g, s);
    };
    g.addEventListener('dispose', gone);
    return s;
  }
}


const USUAL = new Set(['STANDARD', 'OWN_LOOK', 'OWN_SURFACE']);
const NO_COMPILE = Object.getOwnPropertyDescriptor(THREE.Material.prototype, 'onBeforeCompile')?.value as unknown;
const MAPS = ['map', 'alphaMap', 'aoMap', 'lightMap', 'emissiveMap', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'displacementMap', 'envMap', 'specularMap'];

type Lit = THREE.MeshStandardMaterial;

/** Things whose materials agree on this can be one call. Null: only three.js can draw it. */
function keyOf(m: THREE.Material, r: Recipe): string | null {
  const lit = m.type === 'MeshStandardMaterial';
  if (!lit && m.type !== 'MeshBasicMaterial') return null;
  if (lit && leavesOf(m)) {
    r.family = 'leaves';
    return ['leaves', !!(m as Lit).emissiveMap].join('|');
  }
  const adds = m.blending === THREE.AdditiveBlending;
  // What can be seen through is drawn back to front, unless it only adds light or lies on the ground.
  if (m.transparent && !adds && !(m.polygonOffset && !m.depthWrite)) return null;
  if (!adds && m.blending !== THREE.NormalBlending) return null;
  const any = m as unknown as Record<string, unknown>;
  if (MAPS.some((k) => any[k]) || any['wireframe'] || m.alphaTest || m.stencilWrite || !m.colorWrite || m.clippingPlanes || m.depthFunc !== THREE.LessEqualDepth) return null;
  const finish = lit ? finishOf(m) : null;
  if (finish ? !stackedSurfaces() : m.onBeforeCompile !== NO_COMPILE) return null;
  const extra = Object.keys(m.defines ?? {});
  if (extra.some((d) => !USUAL.has(d))) return null;
  r.family = !lit ? 'glow' : finish ? 'surface' : 'plain';
  return [r.family, m.side, m.transparent, m.blending, m.depthWrite, m.depthTest, m.polygonOffset && [m.polygonOffsetFactor, m.polygonOffsetUnits], (m as Lit).fog, extra.sort()].join('|');
}

/** Quick to compare, and different whenever `keyOf` could be. */
const signature = (m: THREE.Material): number =>
  (m.transparent ? 1 : 0) + (m.depthWrite ? 2 : 0) + (m.depthTest ? 4 : 0) + (m.polygonOffset ? 8 : 0) + (m.colorWrite ? 16 : 0) + m.side * 32 + m.blending * 128 + (m.version % 4096) * 1024;

/** Six planes as plain numbers: they are tried on thousands of things a frame. */
class Planes {
  private readonly n = new Float64Array(24);
  set(f: THREE.Frustum): void {
    f.planes.forEach((p, i) => this.n.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4));
  }
  see(x: number, y: number, z: number, r: number): boolean {
    const { n } = this;
    for (let i = 0; i < 24; i += 4) if (n[i] * x + n[i + 1] * y + n[i + 2] * z + n[i + 3] < -r) return false;
    return true;
  }
}

const table = (data: Float32Array | Uint32Array, across: number, format: THREE.PixelFormat, type: THREE.TextureDataType): THREE.DataTexture => {
  const channels = format === THREE.RGBAFormat ? 4 : 1;
  const t = new THREE.DataTexture(data, across, data.length / channels / across, format, type);
  t.needsUpdate = true;
  return t;
};

/** Send only the rows in use. */
function send(t: THREE.DataTexture, rows: number): void {
  const { width } = t.image;
  t.clearUpdateRanges();
  // three.js counts four numbers to a texel here, whatever the format.
  for (let r = 0; r < rows; r++) t.addUpdateRange(r * width * 4, width * 4);
  t.needsUpdate = true;
}

const _box = new THREE.Box3();
const _v = new THREE.Vector3();
const _frustum = new THREE.Frustum();
const _view = new THREE.Matrix4();

export class Flocks {
  private readonly flocks = new Map<string, Flock>();
  private readonly shades = new Map<string, Flock>();
  private readonly recipes = new WeakMap<THREE.Material, Recipe>();
  private readonly seats = new WeakMap<THREE.Mesh, Seat>();
  private readonly swarms = new WeakMap<THREE.InstancedMesh, Swarm>();
  private readonly shapes: Shapes;
  private readonly numbers = new Float32Array(ROOM * NUMBERS);
  private readonly order = new Uint32Array(ORDER_ROOM);
  private readonly told = table(this.numbers, ACROSS, THREE.RGBAFormat, THREE.FloatType);
  private readonly listed = table(this.order, ORDER_ACROSS, THREE.RedIntegerFormat, THREE.UnsignedIntType);
  private readonly shade = { frustum: null as THREE.Frustum | null };
  private readonly seen = new Planes();
  private readonly lit = new Planes();
  /** Whether shadows are drawn this frame. */
  private shading = true;
  private readonly origin = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private pixels = 0;
  private n = 0;
  private frame = 0;
  private readonly taken: THREE.Mesh[] = [];
  /** Everything else that shows, lights and the flocks themselves included: all that three.js needs to look at. */
  readonly rest: THREE.Object3D[] = [];
  /** Off, three.js draws everything itself: for comparing. */
  on = true;
  /** While true, shapes get their place at once (behind the loading screen). */
  private eager = false;

  private constructor(private readonly scene: THREE.Scene, private readonly star: THREE.DirectionalLight, vertices: number, indices: number) {
    this.shapes = new Shapes(vertices, indices);
    this.shapes.onGone = (s) => {
      for (const f of [...this.flocks.values(), ...this.shades.values()]) f.forget(s);
    };
  }

  /** Null where the browser can't draw many shapes in one call. */
  static create(renderer: THREE.WebGLRenderer, scene: THREE.Scene, star: THREE.DirectionalLight): Flocks | null {
    const gl = renderer.getContext() as GL;
    const ext = gl.getExtension('WEBGL_multi_draw') as MultiDraw | null;
    if (!ext) return null;
    if (!ext.taught) {
      // three.js only knows how to draw each shape once per call.
      const plain = ext.multiDrawElementsWEBGL.bind(ext);
      ext.multiDrawElementsWEBGL = (mode, counts, co, type, starts: Starts, so, n) => {
        if (starts.copies) ext.multiDrawElementsInstancedWEBGL(mode, counts, co, type, starts, so, starts.copies, 0, n);
        else plain(mode, counts, co, type, starts, so, n);
      };
      ext.taught = true;
    }
    let [vertices, indices] = [0, 0];
    const counted = new Set<THREE.BufferGeometry>();
    scene.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      const p = g?.attributes?.['position'];
      if (!g || !p || counted.has(g)) return;
      counted.add(g);
      vertices += p.count;
      indices += g.index?.count ?? p.count;
    });
    const f = new Flocks(scene, star, Math.min(3_000_000, Math.ceil(vertices * 1.2) + 300_000), Math.min(9_000_000, Math.ceil(indices * 1.2) + 900_000));
    f.eager = true;
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) f.seat(o as THREE.Mesh);
    });
    f.eager = false;
    return f;
  }

  private recipe(m: THREE.Material): Recipe {
    let r = this.recipes.get(m);
    if (!r) this.recipes.set(m, (r = new Recipe()));
    if (r.frame === this.frame) return r;
    r.frame = this.frame;
    const sig = signature(m);
    if (sig !== r.signature) {
      r.signature = sig;
      r.key = keyOf(m, r);
    }
    if (!r.key) return r;
    const { numbers } = r;
    const { color, vertexColors, opacity } = m as Lit;
    numbers[0] = color.r;
    numbers[1] = color.g;
    numbers[2] = color.b;
    if (r.family !== 'glow') {
      const { roughness, metalness, emissive, emissiveIntensity, flatShading } = m as Lit;
      numbers[3] = roughness;
      numbers[4] = emissive.r * emissiveIntensity;
      numbers[5] = emissive.g * emissiveIntensity;
      numbers[6] = emissive.b * emissiveIntensity;
      numbers[7] = metalness;
      if (r.family === 'surface') {
        const f = finishOf(m)!;
        numbers[8] = f.size.x;
        numbers[9] = f.size.y;
        numbers[10] = f.size.z;
        numbers[11] = f.layer;
      } else if (r.family === 'leaves') leavesOf(m)!.sway.toArray(numbers, 8);
      numbers[12] = flatShading ? 1 : 0;
    }
    numbers[13] = vertexColors ? 1 : 0;
    numbers[14] = opacity;
    return r;
  }

  /** Which flock a mesh is in, or null if three.js draws it. */
  private seat(o: THREE.Mesh): Seat | null {
    const known = this.seats.get(o);
    const m = o.material;
    if (known?.material === m && known.geometry === o.geometry && !known.run.shape.gone && known.receive === o.receiveShadow && known.order === o.renderOrder) {
      const r = known.recipe.frame === this.frame ? known.recipe : this.recipe(m);
      let v = 0;
      const { shape } = known.run;
      for (const a of shape.made) v += a.version;
      shape.count = Math.min(shape.full, known.geometry.drawRange.count);
      if (r.key === known.key && shape.versions === v) return known;
    }
    if (Array.isArray(m) || o.morphTargetInfluences?.length || o.customDepthMaterial || Object.prototype.hasOwnProperty.call(o, 'onBeforeRender')) return null;
    const recipe = this.recipe(m);
    if (!recipe.key) return null;
    if ((o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).morphTexture) return null;
    const shape = this.shapes.of(o.geometry, this.eager);
    if (!shape) return null;
    // Some have a simpler shape to cast their shadow.
    const simple = o.geometry.userData['shade'] as THREE.BufferGeometry | undefined;
    const shade = (simple && this.shapes.of(simple, true)) ?? shape;
    const mirrored = !(o as THREE.InstancedMesh).isInstancedMesh && o.matrixWorld.determinant() < 0;
    const seat: Seat = {
      material: m,
      recipe,
      key: recipe.key,
      geometry: o.geometry,
      receive: o.receiveShadow,
      order: o.renderOrder,
      mirrored,
      run: this.flock(m, recipe, o.receiveShadow, o.renderOrder, mirrored).runOf(shape),
      shade: this.shadeFor(m, recipe.family === 'leaves', mirrored).runOf(shade),
    };
    this.seats.set(o, seat);
    return seat;
  }

  private flock(m: THREE.Material, r: Recipe, receive: boolean, order: number, mirrored: boolean): Flock {
    const key = [r.key, receive, order, mirrored].join('|');
    let f = this.flocks.get(key);
    if (f) return f;
    const { side, transparent, blending, depthWrite, depthTest, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, forceSinglePass } = m;
    const look = { side, transparent, blending, depthWrite, depthTest, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, forceSinglePass, vertexColors: true, fog: (m as Lit).fog };
    const mat = r.family === 'glow' ? new THREE.MeshBasicMaterial(look) : new THREE.MeshStandardMaterial(look);
    mat.defines = { ...m.defines, FLOCK: '' };
    const { family } = r;
    if (family === 'leaves') {
      const { map, emissiveMap, alphaTest } = m as Lit;
      Object.assign(mat, { map, emissiveMap, alphaTest });
    }
    f = new Flock(this.shapes.geometry, mat, this.told, this.listed, mirrored, this.shade, false);
    const { first } = f;
    mat.onBeforeCompile = (s) => teach(s, family, first);
    mat.customProgramCacheKey = () => `flock ${family}`;
    f.receiveShadow = receive;
    f.renderOrder = order;
    this.flocks.set(key, f);
    this.scene.add(f);
    return f;
  }

  private shadeFor(m: THREE.Material, leaves: boolean, mirrored: boolean): Flock {
    const side = m.shadowSide ?? m.side;
    const key = `${side} ${leaves} ${mirrored}`;
    let f = this.shades.get(key);
    if (f) return f;
    f = new Flock(this.shapes.geometry, new THREE.MeshBasicMaterial(leaves ? { side, map: (m as Lit).map, alphaTest: m.alphaTest } : { side }), this.told, this.listed, mirrored, this.shade, true);
    const depth = new THREE.MeshDepthMaterial();
    const { first } = f;
    depth.onBeforeCompile = (s) => {
      s.uniforms['uFirst'] = first;
      s.vertexShader = s.vertexShader.replace('#include <batching_pars_vertex>', PARS).replace('#include <batching_vertex>', PLACE);
    };
    depth.customProgramCacheKey = () => 'flock shade';
    f.customDepthMaterial = depth;
    this.shades.set(key, f);
    this.scene.add(f);
    return f;
  }

  /** Gather what is to be seen, and (`shadows`) what casts shadows into it. Call `release` once it is drawn. */
  gather(camera: THREE.PerspectiveCamera, height: number, shadows: boolean): void {
    const { scene, star } = this;
    this.rest.length = 0;
    camera.updateMatrixWorld();
    if (!this.on) {
      scene.updateMatrixWorld();
      for (const f of [...this.flocks.values(), ...this.shades.values()]) f._multiDrawCount = 0;
      return;
    }
    this.frame++;
    this.n = 0;
    star.updateMatrixWorld();
    star.target.updateMatrixWorld();
    // Shadows left as they were must go on being looked up where they were drawn.
    this.shading = shadows;
    if (shadows) {
      star.shadow.updateMatrices(star);
      this.shade.frustum = star.shadow.getFrustum();
      this.lit.set(this.shade.frustum);
    }
    this.seen.set(_frustum.setFromProjectionMatrix(_view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    // Places are told from near the camera, so that they stay exact far from the middle of the world.
    this.origin.copy(this.eye).round();
    this.pixels = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const stirred = place(scene, false);
    for (const c of scene.children) this.top(c, stirred);
    let at = 0;
    for (const f of this.flocks.values()) at = this.line(f, at);
    for (const f of this.shades.values()) at = this.line(f, at);
    send(this.told, Math.ceil(this.n / PER_ROW));
    send(this.listed, Math.ceil(at / ORDER_ACROSS));
  }

  release(): void {
    for (const o of this.taken) o.layers.mask = 1;
    this.taken.length = 0;
  }

  /** A realm that is neither in view nor casting shadows into it needs no going through, but for its lights and what shows from afar. */
  private top(o: THREE.Object3D, stirred: boolean): void {
    // Out of the picture altogether (surroundings.ts), but the lights must stay: their number is built into every shader.
    if (o.userData['away']) {
      const moved = place(o, stirred);
      for (const c of o.children) if ((c as THREE.Light).isLight) this.walk(c, moved, false);
      return;
    }
    const ball = o.userData['bounds'] as THREE.Sphere | undefined;
    if (!ball || !o.visible || this.seen.see(ball.center.x, ball.center.y, ball.center.z, ball.radius) || (this.shading && this.lit.see(ball.center.x, ball.center.y, ball.center.z, ball.radius))) {
      this.walk(o, stirred, false);
      return;
    }
    const moved = place(o, stirred);
    for (const c of o.children) if (c.userData['far']) this.walk(c, moved, false);
  }

  /** Go through all that shows, putting each thing where it belongs in the world on the way (`stirred`: what it hangs on has moved). */
  private walk(o: THREE.Object3D, stirred: boolean, placed: boolean): void {
    if (!o.visible) {
      // Worked out afresh when it is next shown.
      o.matrixWorldNeedsUpdate = true;
      return;
    }
    if (!placed) {
      if (o.updateMatrixWorld === placeAll) stirred = place(o, stirred);
      else {
        // It has a way of its own, which does what hangs on it as well.
        o.updateMatrixWorld(stirred);
        placed = true;
      }
    }
    const mesh = o as THREE.SkinnedMesh & THREE.Light & THREE.Line & THREE.Points & THREE.Sprite & Flock;
    if (mesh.isMesh) {
      if (mesh.isSkinnedMesh || (mesh.isBatchedMesh) || o.layers.mask !== 1 || !this.consider(mesh)) this.rest.push(o);
    } else if (mesh.isLight || mesh.isLine || mesh.isPoints || mesh.isSprite) this.rest.push(o);
    const { children } = o;
    for (const c of children) this.walk(c, stirred, placed);
  }

  /** Take a mesh into its flock if it can be. */
  private consider(o: THREE.Mesh): boolean {
    const swarm = (o as THREE.InstancedMesh).isInstancedMesh;
    if ((swarm && (o as THREE.InstancedMesh).count > SWARM) || !(o.material as THREE.Material).visible) return false;
    const seat = this.seat(o);
    if (!seat || this.n + (swarm ? (o as THREE.InstancedMesh).count : 1) > ROOM) return false;
    if (swarm) this.all(o as THREE.InstancedMesh, seat);
    else this.one(o, seat);
    o.layers.mask = 0;
    this.taken.push(o);
    return true;
  }

  /** In which passes something shows, 0…3: seen, casting a shadow. */
  private passes(x: number, y: number, z: number, r: number, casts: boolean): number {
    const { eye } = this;
    const size = (r * this.pixels) / Math.max(1e-3, Math.hypot(x - eye.x, y - eye.y, z - eye.z));
    if (size < SPECK) return 0;
    return (this.seen.see(x, y, z, r) ? 1 : 0) + (casts && this.shading && size > SPECK_SHADE && this.lit.see(x, y, z, r) ? 2 : 0);
  }

  private one(o: THREE.Mesh, seat: Seat): void {
    const e = o.matrixWorld.elements;
    const { x, y, z, r } = seat.run.shape;
    const scale = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    const which = this.passes(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], r * scale, o.castShadow);
    if (!which) return;
    const k = this.add(seat, which);
    const { numbers, origin } = this;
    for (let i = 0; i < 3; i++) {
      numbers[k + i * 4] = e[i];
      numbers[k + i * 4 + 1] = e[4 + i];
      numbers[k + i * 4 + 2] = e[8 + i];
    }
    // Mirrored things are told as seen in the mirror: their flock turns them back.
    numbers[k + 3] = e[12] - origin.x;
    numbers[k + 7] = e[13] - origin.y;
    numbers[k + 11] = e[14] - origin.z;
    numbers[k + 27] = 0;
    if (seat.mirrored) for (let i = 0; i < 4; i++) numbers[k + i] *= -1;
  }

  private all(o: THREE.InstancedMesh, seat: Seat): void {
    const { rows, balls, round, most } = this.swarm(o, seat.run.shape);
    const near = Math.max(1e-3, round.center.distanceTo(this.eye) - round.radius);
    if (most * this.pixels < SPECK * near) return;
    const seen = this.seen.see(round.center.x, round.center.y, round.center.z, round.radius);
    const casts = o.castShadow && this.shading && this.lit.see(round.center.x, round.center.y, round.center.z, round.radius);
    if (!seen && !casts) return;
    const tint = o.instanceColor?.array;
    const { numbers, origin } = this;
    for (let i = 0; i < o.count; i++) {
      const b = i * 4;
      const which = this.passes(balls[b], balls[b + 1], balls[b + 2], balls[b + 3], casts);
      if (!which) continue;
      const k = this.add(seat, which);
      const at = i * 12;
      for (let j = 0; j < 12; j++) numbers[k + j] = rows[at + j];
      numbers[k + 3] -= origin.x;
      numbers[k + 7] -= origin.y;
      numbers[k + 11] -= origin.z;
      if (tint) {
        numbers[k + 12] *= tint[i * 3];
        numbers[k + 13] *= tint[i * 3 + 1];
        numbers[k + 14] *= tint[i * 3 + 2];
      }
      numbers[k + 27] = i;
    }
  }

  /** Give a thing its place in the table, with what it is made of, and list it. Returns where its numbers start. */
  private add(seat: Seat, which: number): number {
    const slot = this.n++;
    const k = slot * NUMBERS;
    const { numbers } = this;
    const made = seat.recipe.numbers;
    for (let i = 0; i < 15; i++) numbers[k + 12 + i] = made[i];
    if (which & 1) push(seat.run, slot);
    if (which & 2) push(seat.shade, slot);
    return k;
  }

  private swarm(o: THREE.InstancedMesh, shape: Shape): Swarm {
    let s = this.swarms.get(o);
    const { version } = o.instanceMatrix;
    if (s?.version === version && s.count === o.count && s.geometry === o.geometry && s.at.equals(o.matrixWorld)) return s;
    if (!s || s.rows.length < o.count * 12) {
      const n = o.instanceMatrix.count;
      s = { version, count: 0, geometry: o.geometry, at: new THREE.Matrix4(), rows: new Float32Array(n * 12), balls: new Float32Array(n * 4), round: new THREE.Sphere(), most: 0 };
      this.swarms.set(o, s);
    }
    s.version = version;
    s.count = o.count;
    s.geometry = o.geometry;
    s.at.copy(o.matrixWorld);
    const w = o.matrixWorld.elements;
    const a = o.instanceMatrix.array;
    const { rows, balls, round } = s;
    _box.makeEmpty();
    s.most = 0;
    for (let i = 0; i < o.count; i++) {
      const m = i * 16;
      const to = i * 12;
      let most = 0;
      for (let c = 0; c < 4; c++) {
        const [x, y, z] = [a[m + c * 4], a[m + c * 4 + 1], a[m + c * 4 + 2]];
        let long = 0;
        for (let r = 0; r < 3; r++) {
          const v = w[r] * x + w[4 + r] * y + w[8 + r] * z + (c === 3 ? w[12 + r] : 0);
          rows[to + r * 4 + c] = v;
          long += v * v;
        }
        if (c < 3) most = Math.max(most, long);
      }
      for (let r = 0; r < 3; r++) balls[i * 4 + r] = rows[to + r * 4] * shape.x + rows[to + r * 4 + 1] * shape.y + rows[to + r * 4 + 2] * shape.z + rows[to + r * 4 + 3];
      const r = Math.sqrt(most) * shape.r;
      balls[i * 4 + 3] = r;
      // Those shrunk to nothing are not there.
      if (!r) continue;
      s.most = Math.max(s.most, r);
      _box.expandByPoint(_v.fromArray(balls, i * 4));
    }
    _box.getBoundingSphere(round);
    round.radius = Math.max(0, round.radius) + s.most;
    return s;
  }

  /** Write a flock's lists into the order from `at` on, and return where they end. */
  private line(f: Flock, at: number): number {
    const { order, origin } = this;
    let [shapes, things] = [0, 0];
    for (const r of f.runs) {
      if (!r.n) continue;
      shapes++;
      things += r.n;
    }
    f._multiDrawCount = 0;
    if (!shapes) return at;
    if (at + shapes + things > ORDER_ROOM) {
      for (const r of f.runs) r.n = 0;
      return at;
    }
    f.first.value = at;
    let next = at + shapes;
    const { _multiDrawStarts: starts, _multiDrawCounts: counts } = f;
    const copies = starts.copies!;
    for (const r of f.runs) {
      if (!r.n) continue;
      const i = f._multiDrawCount++;
      starts[i] = r.shape.start * 4;
      counts[i] = r.shape.count;
      copies[i] = r.n;
      order[at + i] = next;
      for (let j = 0; j < r.n; j++) order[next++] = r.slots[j];
      r.n = 0;
    }
    f.matrixWorld.makeTranslation(origin);
    if (f.mirrored) f.matrixWorld.elements[0] = -1;
    return next;
  }
}

function push(r: Run, slot: number): void {
  if (r.n === r.slots.length) {
    const more = new Int32Array(r.n * 2);
    more.set(r.slots);
    r.slots = more;
  }
  r.slots[r.n++] = slot;
}
