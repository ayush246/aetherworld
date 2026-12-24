import * as THREE from 'three';

/** Sprite shapes in public/textures/particles.png (drawn by tools/particles.mjs), in sheet order. */
export const SPRITES = ['soft', 'smoke', 'smoke2', 'spark', 'star', 'flame', 'shard', 'ring'] as const;
export type Sprite = (typeof SPRITES)[number];

export interface EmitOptions {
  pos: THREE.Vector3;
  count?: number;
  /** Base velocity added to every particle. */
  vel?: THREE.Vector3;
  /** Random speed in a sphere. */
  speed?: number;
  /** Random position offset radius. */
  spread?: number;
  color: THREE.ColorRepresentation;
  color2?: THREE.ColorRepresentation;
  size?: number;
  sizeEnd?: number;
  life?: number;
  lifeVar?: number;
  gravity?: number;
  drag?: number;
  /** Brightness multiplier (HDR, drives bloom). */
  intensity?: number;
  /**
   * Sprite shape. Left out, glows pick 'spark' for small fast particles and 'soft' otherwise;
   * smoke picks one of the two puffs.
   */
  sprite?: Sprite;
}

const vert = /* glsl */ `
  attribute float aSize;
  attribute vec4 aColor;
  attribute float aSprite;
  attribute float aRot;
  attribute vec3 aVel;
  varying vec4 vColor;
  varying float vSprite;
  varying float vRot;
  uniform float uScale;
  uniform float uAlpha;
  uniform float uMaxSize;
  uniform float uAspect;
  uniform vec3 uLight;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float z = -mvPosition.z;
    vColor = vec4(aColor.rgb * uLight, aColor.a);
    // Fade out particles that get very close to the camera instead of filling the screen.
    vColor.a *= smoothstep(0.6, 3.0, z) * uAlpha;
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = min(aSize * uScale / max(0.1, z), uMaxSize);
    vSprite = aSprite;
    vRot = aRot;
    // Sparks lie along their motion as seen on screen.
    if (aSprite > 2.5 && aSprite < 3.5) {
      vec4 ahead = projectionMatrix * modelViewMatrix * vec4(position + aVel * 0.05, 1.0);
      vec2 d = ahead.xy / ahead.w - gl_Position.xy / gl_Position.w;
      d.x *= uAspect;
      vRot = length(d) > 1e-5 ? atan(d.y, d.x) : aRot;
    }
    #include <fog_vertex>
  }
`;

const frag = /* glsl */ `
  varying vec4 vColor;
  varying float vSprite;
  varying float vRot;
  uniform float uSoft;
  uniform sampler2D uMap;
  uniform float uHasMap;
  #include <fog_pars_fragment>
  void main() {
    // Up is +y, as in the sprite sheet.
    vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
    float a;
    if (uHasMap > 0.5) {
      float c = cos(vRot), s = sin(vRot);
      vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
      if (abs(q.x) > 0.5 || abs(q.y) > 0.5) discard;
      float col = mod(vSprite, 4.0);
      float row = floor(vSprite / 4.0 + 0.01);
      vec2 uv = vec2((col + q.x + 0.5) * 0.25, 0.5 - row * 0.5 + (q.y + 0.5) * 0.5);
      a = texture2D(uMap, uv).a;
    } else {
      float d = length(p) * 2.0;
      if (d > 1.0) discard;
      a = pow(1.0 - d, uSoft);
    }
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb, vColor.a * a);
    #include <fog_fragment>
  }
`;

const SPRITE_INDEX = Object.fromEntries(SPRITES.map((s, i) => [s, i])) as Record<Sprite, number>;

let sheet: THREE.Texture | null = null;
const waiting: THREE.ShaderMaterial[] = [];
/** The sprite sheet, loaded once and shared; materials switch to it when it arrives. */
function useSheet(mat: THREE.ShaderMaterial): void {
  if (sheet) {
    if (sheet.image) {
      mat.uniforms['uMap'].value = sheet;
      mat.uniforms['uHasMap'].value = 1;
    } else waiting.push(mat);
    return;
  }
  waiting.push(mat);
  sheet = new THREE.TextureLoader().load(
    '/textures/particles.png',
    (t) => {
      for (const m of waiting) {
        m.uniforms['uMap'].value = t;
        m.uniforms['uHasMap'].value = 1;
      }
      waiting.length = 0;
    },
    undefined,
    // Without the sheet, particles stay plain soft dots.
    () => console.warn('Particle sprites unavailable; using plain particles.'),
  );
  sheet.colorSpace = THREE.NoColorSpace;
}

/** Gravity from which a particle counts as a solid bit (spark, chip) that bounces off the ground. */
const HEAVY = 3;

/** CPU-simulated point particles drawn in one call. */
export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private alive = 0;
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly c1: Float32Array;
  private readonly c2: Float32Array;
  private readonly s: Float32Array; // s0, s1
  private readonly l: Float32Array; // life, maxLife, gravity, drag
  private readonly g: Float32Array; // ground height below (-Infinity: none)
  /** Ground height under a point, so heavy bits land instead of sinking in. */
  floorAt: ((p: THREE.Vector3) => number) | null = null;
  /** Metres per second that light particles (smoke) drift, fully once they have aged. */
  readonly wind = new THREE.Vector3();
  private readonly r: Float32Array; // rotation, spin, sprite
  private readonly aPos: Float32Array;
  private readonly aCol: Float32Array;
  private readonly aSize: Float32Array;
  private readonly aSprite: Float32Array;
  private readonly aRot: Float32Array;
  private readonly aVel: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly tmpA = new THREE.Color();
  private readonly tmpB = new THREE.Color();

  constructor(max: number, private readonly additive: boolean) {
    this.max = max;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.c2 = new Float32Array(max * 3);
    this.s = new Float32Array(max * 2);
    this.l = new Float32Array(max * 4);
    this.g = new Float32Array(max);
    this.r = new Float32Array(max * 3);
    this.aPos = new Float32Array(max * 3);
    this.aCol = new Float32Array(max * 4);
    this.aSize = new Float32Array(max);
    this.aSprite = new Float32Array(max);
    this.aRot = new Float32Array(max);
    this.aVel = new Float32Array(max * 3);
    this.geo = new THREE.BufferGeometry();
    const dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', dyn(this.aPos, 3));
    this.geo.setAttribute('aColor', dyn(this.aCol, 4));
    this.geo.setAttribute('aSize', dyn(this.aSize, 1));
    this.geo.setAttribute('aSprite', dyn(this.aSprite, 1));
    this.geo.setAttribute('aRot', dyn(this.aRot, 1));
    this.geo.setAttribute('aVel', dyn(this.aVel, 3));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uScale: { value: 400 },
          uSoft: { value: additive ? 1.6 : 1.2 },
          uAlpha: { value: additive ? 1 : 0.7 },
          uMaxSize: { value: additive ? 160 : 260 },
          uAspect: { value: 16 / 9 },
          uLight: { value: new THREE.Color(1, 1, 1) },
          uMap: { value: null },
          uHasMap: { value: 0 },
        },
      ]),
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: true,
    });
    if (typeof document !== 'undefined') useSheet(mat);
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 10 : 9;
  }

  setViewportHeight(h: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms['uScale'].value = h * 0.5;
  }

  /** The light smoke is seen by (glows bring their own). */
  setLight(r: number, g: number, b: number): void {
    ((this.points.material as THREE.ShaderMaterial).uniforms['uLight'].value as THREE.Color).setRGB(r, g, b);
  }

  setAspect(aspect: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms['uAspect'].value = aspect;
  }

  emit(o: EmitOptions): void {
    const count = o.count ?? 10;
    const speed = o.speed ?? 2;
    const spread = o.spread ?? 0;
    const size = o.size ?? 0.4;
    const sizeEnd = o.sizeEnd ?? size * 0.2;
    const life = o.life ?? 0.8;
    const lifeVar = o.lifeVar ?? 0.3;
    const k = o.intensity ?? 1;
    this.tmpA.set(o.color).multiplyScalar(k);
    this.tmpB.set(o.color2 ?? o.color).multiplyScalar(k);
    const fast = speed + (o.vel ? o.vel.length() : 0);
    const auto: Sprite | null = o.sprite ?? (!this.additive ? null : size <= 0.22 && fast >= 3 ? 'spark' : 'soft');
    const floor = (o.gravity ?? 0) >= HEAVY && this.floorAt ? this.floorAt(o.pos) + 0.03 : -Infinity;
    for (let n = 0; n < count; n++) {
      if (this.alive >= this.max) return;
      const i = this.alive++;
      // Random direction in unit sphere.
      let x = 0, y = 0, z = 0, d = 2;
      while (d > 1) {
        x = Math.random() * 2 - 1;
        y = Math.random() * 2 - 1;
        z = Math.random() * 2 - 1;
        d = x * x + y * y + z * z;
      }
      const r = Math.random();
      this.p[i * 3] = o.pos.x + x * spread * r;
      this.p[i * 3 + 1] = o.pos.y + y * spread * r;
      this.p[i * 3 + 2] = o.pos.z + z * spread * r;
      this.v[i * 3] = (o.vel?.x ?? 0) + x * speed;
      this.v[i * 3 + 1] = (o.vel?.y ?? 0) + y * speed;
      this.v[i * 3 + 2] = (o.vel?.z ?? 0) + z * speed;
      this.c1[i * 3] = this.tmpA.r;
      this.c1[i * 3 + 1] = this.tmpA.g;
      this.c1[i * 3 + 2] = this.tmpA.b;
      this.c2[i * 3] = this.tmpB.r;
      this.c2[i * 3 + 1] = this.tmpB.g;
      this.c2[i * 3 + 2] = this.tmpB.b;
      const sprite: Sprite = auto ?? (Math.random() < 0.5 ? 'smoke' : 'smoke2');
      // Thin shapes need a bigger square to read at the same size.
      const grow = sprite === 'spark' ? 2.2 : sprite === 'star' ? 1.6 : sprite === 'flame' ? 1.3 : 1;
      this.s[i * 2] = size * (0.7 + Math.random() * 0.6) * grow;
      this.s[i * 2 + 1] = sizeEnd * grow;
      const lf = Math.max(0.05, life + (Math.random() * 2 - 1) * lifeVar);
      this.l[i * 4] = lf;
      this.l[i * 4 + 1] = lf;
      this.l[i * 4 + 2] = o.gravity ?? 0;
      this.l[i * 4 + 3] = o.drag ?? 1;
      this.g[i] = floor;
      // Smoke and shards tumble; flames stay upright with a little sway; stars twinkle round.
      const spin = sprite === 'smoke' || sprite === 'smoke2' ? (Math.random() - 0.5) * 1.2 : sprite === 'shard' ? (Math.random() - 0.5) * 10 : sprite === 'star' ? (Math.random() - 0.5) * 2 : 0;
      this.r[i * 3] = sprite === 'flame' ? (Math.random() - 0.5) * 0.3 : Math.random() * Math.PI * 2;
      this.r[i * 3 + 1] = spin;
      this.r[i * 3 + 2] = SPRITE_INDEX[sprite];
    }
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.alive) {
      const li = i * 4;
      this.l[li] -= dt;
      if (this.l[li] <= 0) {
        this.kill(i);
        continue;
      }
      const drag = Math.exp(-this.l[li + 3] * dt);
      const pi = i * 3;
      this.v[pi] *= drag;
      this.v[pi + 1] = this.v[pi + 1] * drag - this.l[li + 2] * dt;
      this.v[pi + 2] *= drag;
      this.p[pi] += this.v[pi] * dt;
      this.p[pi + 1] += this.v[pi + 1] * dt;
      this.p[pi + 2] += this.v[pi + 2] * dt;
      const t = 1 - this.l[li] / this.l[li + 1];
      if (this.p[pi + 1] < this.g[i]) {
        // Down it came: a lower hop each time, losing speed along the ground.
        this.p[pi + 1] = this.g[i];
        this.v[pi + 1] = Math.abs(this.v[pi + 1]) * 0.38;
        this.v[pi] *= 0.6;
        this.v[pi + 2] *= 0.6;
        this.r[pi + 1] *= 0.5;
      }
      if (!this.additive) {
        this.p[pi] += this.wind.x * t * dt;
        this.p[pi + 2] += this.wind.z * t * dt;
      }
      this.aPos[pi] = this.p[pi];
      this.aPos[pi + 1] = this.p[pi + 1];
      this.aPos[pi + 2] = this.p[pi + 2];
      this.aVel[pi] = this.v[pi];
      this.aVel[pi + 1] = this.v[pi + 1];
      this.aVel[pi + 2] = this.v[pi + 2];
      const ci = i * 4;
      this.aCol[ci] = this.c1[pi] + (this.c2[pi] - this.c1[pi]) * t;
      this.aCol[ci + 1] = this.c1[pi + 1] + (this.c2[pi + 1] - this.c1[pi + 1]) * t;
      this.aCol[ci + 2] = this.c1[pi + 2] + (this.c2[pi + 2] - this.c1[pi + 2]) * t;
      this.aCol[ci + 3] = Math.min(1, t * 10) * (1 - t);
      // Smoke billows out quickly, then lingers.
      this.aSize[i] = this.s[i * 2] + (this.s[i * 2 + 1] - this.s[i * 2]) * (this.additive ? t : t * (2 - t));
      this.r[pi] += this.r[pi + 1] * dt;
      this.aRot[i] = this.r[pi];
      this.aSprite[i] = this.r[pi + 2];
      i++;
    }
    this.geo.setDrawRange(0, this.alive);
    if (!this.alive) return;
    // Send only the live ones to the GPU: the buffers have room for many times that.
    for (const name of ['position', 'aColor', 'aSize', 'aSprite', 'aRot', 'aVel']) {
      const a = this.geo.attributes[name] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.alive * a.itemSize);
      a.needsUpdate = true;
    }
  }

  get count(): number {
    return this.alive;
  }

  private kill(i: number): void {
    const last = --this.alive;
    if (i === last) return;
    copy(this.p, i, last, 3);
    copy(this.v, i, last, 3);
    copy(this.c1, i, last, 3);
    copy(this.c2, i, last, 3);
    copy(this.s, i, last, 2);
    copy(this.l, i, last, 4);
    copy(this.r, i, last, 3);
    this.g[i] = this.g[last];
  }
}

function copy(a: Float32Array, to: number, from: number, stride: number): void {
  for (let k = 0; k < stride; k++) a[to * stride + k] = a[from * stride + k];
}
