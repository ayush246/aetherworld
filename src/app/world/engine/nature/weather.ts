/**
 * Weather and ambience.
 *
 * Every realm has its own sky: rain and thunderstorms over the grove and the citadel, snow
 * on Shatterpeak, ash and rising embers in the Ember Wastes, sandstorms on the Mirage,
 * drifting petals in the Mindscape, data sparks on the Circuit, fireflies after dark. The
 * weather is a pure function of universe time (no save needed): each realm rolls a new
 * spell every few minutes, fading in and out.
 *
 * What falls fills a box around the camera. Every flake has its own place and way of going, and
 * comes back in on the other side when it leaves the box, so the graphics card can work out where
 * they all are from the time alone.
 */
import * as THREE from 'three';
import type { Realm } from '../land/realm';
import { wind } from './wind';

const LAYERS = ['rain', 'snow', 'ash', 'embers', 'petals', 'sand', 'sparks', 'fireflies', 'motes'] as const;
type Layer = (typeof LAYERS)[number];

/** A spell of weather: what falls, how hard, how windy, how foggy, and whether it thunders. */
interface Spell {
  name: string;
  layers: Partial<Record<Layer, number>>;
  wind: number;
  fog: number;
  thunder?: boolean;
}

const CLEAR: Spell = { name: 'Clear', layers: {}, wind: 0.25, fog: 0 };

/** Each realm's possible spells (weights) plus what is always in the air there. */
const CLIMATE: Record<string, { always?: Partial<Record<Layer, number>>; night?: Partial<Record<Layer, number>>; spells: [Spell, number][] }> = {
  nexus: { always: { motes: 0.25 }, spells: [[CLEAR, 3], [{ name: 'Data drizzle', layers: { rain: 0.35, sparks: 0.4 }, wind: 0.3, fog: 0.4 }, 1]] },
  ember: {
    always: { embers: 0.6, ash: 0.35 },
    spells: [[{ name: 'Smouldering', layers: {}, wind: 0.3, fog: 0.3 }, 2], [{ name: 'Ashfall', layers: { ash: 1, embers: 0.6 }, wind: 0.5, fog: 1.6 }, 1]],
  },
  mind: { always: { petals: 0.35 }, spells: [[CLEAR, 2], [{ name: 'Petal storm', layers: { petals: 1 }, wind: 0.8, fog: 0.4 }, 1]] },
  arcane: {
    night: { fireflies: 0.9 },
    always: { motes: 0.35 },
    spells: [[CLEAR, 2], [{ name: 'Drizzle', layers: { rain: 0.45 }, wind: 0.4, fog: 0.8 }, 1], [{ name: 'Rain', layers: { rain: 0.9 }, wind: 0.6, fog: 1.4 }, 1]],
  },
  forge: { always: { ash: 0.3, embers: 0.3 }, spells: [[{ name: 'Smog', layers: { ash: 0.6 }, wind: 0.2, fog: 1.5 }, 1], [CLEAR, 1]] },
  umbra: { always: { motes: 0.6 }, spells: [[{ name: 'Gloom', layers: { motes: 1 }, wind: 0.2, fog: 2 }, 1], [CLEAR, 1]] },
  citadel: {
    spells: [[CLEAR, 3], [{ name: 'Rain', layers: { rain: 0.8 }, wind: 0.55, fog: 1.2 }, 1], [{ name: 'Thunderstorm', layers: { rain: 1 }, wind: 0.9, fog: 1.8, thunder: true }, 1]],
  },
  mirage: { spells: [[{ name: 'Heat haze', layers: { sand: 0.2 }, wind: 0.3, fog: 0.4 }, 2], [{ name: 'Sandstorm', layers: { sand: 1 }, wind: 1, fog: 4 }, 1]] },
  circuit: { always: { sparks: 0.5 }, spells: [[CLEAR, 2], [{ name: 'Surge', layers: { sparks: 1, rain: 0.3 }, wind: 0.5, fog: 0.6 }, 1]] },
  shatter: {
    always: { snow: 0.3 },
    spells: [[{ name: 'Flurries', layers: { snow: 0.6 }, wind: 0.4, fog: 0.8 }, 2], [{ name: 'Blizzard', layers: { snow: 1 }, wind: 1, fog: 3.5 }, 1], [CLEAR, 1]],
  },
  wild: {
    night: { fireflies: 1 },
    spells: [[CLEAR, 2], [{ name: 'Rain', layers: { rain: 0.8 }, wind: 0.6, fog: 1.2 }, 2], [{ name: 'Thunderstorm', layers: { rain: 1 }, wind: 1, fog: 1.8, thunder: true }, 1]],
  },
  // Under the sea it is the current that blows, and what drifts is plankton. The fog is that of surroundings.ts.
  abyss: { always: { motes: 0.55 }, night: { fireflies: 0.5 }, spells: [[{ name: 'Still water', layers: {}, wind: 0.35, fog: 0 }, 2], [{ name: 'Plankton bloom', layers: { motes: 1, fireflies: 0.4 }, wind: 0.45, fog: 0 }, 1], [{ name: 'Spring tide', layers: { motes: 0.7 }, wind: 0.95, fog: 0 }, 1]] },
  aerie: { always: { petals: 0.12 }, spells: [[CLEAR, 2], [{ name: 'High winds', layers: { petals: 0.5 }, wind: 1, fog: 0 }, 1], [{ name: 'In the clouds', layers: {}, wind: 0.4, fog: 2.6 }, 1]] },
  under: { always: { fireflies: 0.5, motes: 0.3 }, spells: [[{ name: 'Still air', layers: {}, wind: 0.08, fog: 0 }, 3], [{ name: 'Spore fall', layers: { snow: 0.12, motes: 1 }, wind: 0.12, fog: 0 }, 1], [{ name: 'Glow-worm night', layers: { fireflies: 1 }, wind: 0.08, fog: 0 }, 1]] },
};

/** Seconds of universe time per weather spell. */
const SPELL = 260;
const BASE_FOG = 0.0003;

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A soft dot: solid flakes (snow, ash), or a point of light with a faint halo. */
function dotTexture(light: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  if (light) {
    grad.addColorStop(0.12, 'rgba(255,255,255,0.75)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.2)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.05)');
  } else grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One kind of thing in the air. */
interface Fall {
  /** How many at full strength. */
  count: number;
  /** The box they fill (metres), and how far above the camera its middle is. */
  box: readonly [number, number, number];
  lift: number;
  /** Where they go (metres a second), and how much that differs between them. */
  go: readonly [number, number, number];
  differ: number;
  /** How far they waver from their line. */
  waver: number;
  size: readonly [number, number];
  color: readonly [number, number, number, number];
  /** Streaks along the way they go: [width, length] for size 1. Others are round. */
  streak?: readonly [number, number];
  light?: boolean;
}

const FALLS: Record<Layer, Fall> = {
  rain: { count: 3600, box: [80, 44, 80], lift: 6, go: [2, -30, 0.8], differ: 4, waver: 0, size: [0.8, 1.2], color: [0.7, 0.8, 1, 0.38], streak: [0.018, 1.1] },
  snow: { count: 6500, box: [80, 36, 80], lift: 5, go: [0.8, -2.6, 0.3], differ: 0.8, waver: 0.5, size: [0.12, 0.26], color: [1, 1, 1, 0.85] },
  ash: { count: 3700, box: [70, 32, 70], lift: 5, go: [0.5, -1.4, 0.2], differ: 0.5, waver: 0.4, size: [0.1, 0.22], color: [0.22, 0.2, 0.2, 0.9] },
  embers: { count: 720, box: [60, 24, 60], lift: 4, go: [0.3, 2.6, 0], differ: 1.2, waver: 0.8, size: [0.08, 0.15], color: [3, 1.1, 0.3, 1], light: true },
  petals: { count: 1250, box: [60, 28, 60], lift: 4, go: [2.6, -1.2, 0.9], differ: 0.8, waver: 0.8, size: [0.28, 0.45], color: [1.2, 0.55, 1.05, 0.95] },
  sand: { count: 7000, box: [80, 14, 70], lift: 2, go: [16, 0.3, 1], differ: 3, waver: 0.5, size: [0.6, 1.1], color: [0.85, 0.7, 0.45, 0.45], streak: [0.02, 0.6] },
  sparks: { count: 220, box: [60, 20, 60], lift: 3, go: [0, 4.5, 0], differ: 2, waver: 0, size: [0.6, 1], color: [1.3, 2.4, 0.4, 1], streak: [0.035, 0.5], light: true },
  fireflies: { count: 310, box: [60, 12, 60], lift: 0, go: [0, 0.15, 0], differ: 0.4, waver: 1.2, size: [0.22, 0.34], color: [3.2, 5.2, 1.2, 1], light: true },
  motes: { count: 480, box: [60, 16, 60], lift: 1, go: [0, 0.4, 0], differ: 0.3, waver: 0.6, size: [0.12, 0.22], color: [1.8, 1.4, 3.2, 0.8], light: true },
};

/** Everything in the air repeats itself after this many seconds, which nobody will ever notice. */
const ROUND = 600;

const FALL_VERTEX = `
attribute vec4 seed;
uniform vec3 uBox, uGo;
uniform vec4 uKind; // lift, differ, waver, streak width (0: round)
uniform vec3 uSize; // least, most, streak length
uniform float uPhase;
varying vec2 vAt;
varying float vFade;
#include <fog_pars_vertex>
void main() {
  // Whole trips through the box in one round, so that the round has no seam (and no big numbers).
  vec3 way = uGo + (fract(seed.yzx * 7.13 + seed.w) - 0.5) * uKind.y * vec3(2.0, 1.0, 2.0);
  vec3 trips = floor(way * ${ROUND.toFixed(1)} / uBox + 0.5);
  vec3 middle = cameraPosition + vec3(0.0, uKind.x, 0.0);
  vec3 at = fract(seed.xyz + fract(trips * uPhase) - fract(middle / uBox));
  vec3 rim = 1.0 - abs(at * 2.0 - 1.0);
  vFade = smoothstep(0.0, 0.16, min(rim.x, min(rim.y, rim.z)));
  vec3 p = middle + (at - 0.5) * uBox;
  p += uKind.z * sin(6.2831853 * (floor(vec3(70.0, 50.0, 90.0) * (0.6 + seed.wxy)) * uPhase + seed.zwx));
  float size = mix(uSize.x, uSize.y, seed.w);
  vAt = position.xy;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  if (uKind.w > 0.0) {
    vec3 along = normalize((viewMatrix * vec4(way, 0.0)).xyz);
    vec3 side = normalize(cross(along, mvPosition.xyz));
    // Close to the eye a drop is a hair, not a plank.
    float wide = min(2.0 * uKind.w * size, -mvPosition.z * 0.0022);
    mvPosition.xyz += side * position.x * wide + along * position.y * uSize.z * size;
  } else mvPosition.xy += position.xy * size;
  // Nothing hits the lens.
  vFade *= smoothstep(1.0, 7.0, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FALL_FRAGMENT = `
uniform vec4 uColor;
uniform vec3 uLit;
uniform sampler2D uDot;
uniform vec4 uKind;
varying vec2 vAt;
varying float vFade;
#include <common>
#include <fog_pars_fragment>
void main() {
  float a = uKind.w > 0.0 ? 1.0 - smoothstep(0.2, 0.5, abs(vAt.x)) : texture2D(uDot, vAt + 0.5).a;
  gl_FragColor = vec4(uColor.rgb, uColor.a * a * vFade);
  #ifdef LIGHT
    // Light adds to what is behind it, so mist only dims it.
    #ifdef USE_FOG
      gl_FragColor.a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #endif
  #else
    gl_FragColor.rgb *= uLit;
    #include <fog_fragment>
  #endif
}`;

interface LayerSys {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  level: number;
}

export class Weather {
  private readonly layers = new Map<Layer, LayerSys>();
  private readonly tex = dotTexture(false);
  private readonly lightTex = dotTexture(true);
  /** The realm the camera is in (null in the void between realms). */
  realm: Realm | null = null;
  /** Human-readable weather where the camera is, for the HUD. */
  label = '';
  /** How hard it is raining where the camera is (for the sound). */
  get rainLevel(): number {
    return this.layers.get('rain')?.level ?? 0;
  }
  /** 0…1: how much the weather darkens the day (storms, sandstorms, blizzards). */
  get gloom(): number {
    return Math.min(0.55, this.fog * 0.16);
  }
  /** Lightning: 0…1, decays quickly. */
  flash = 0;
  private fog = 0;
  private nextBolt = 4;
  private thunderCb: ((dist: number) => void) | null = null;

  private readonly phase = { value: 0 };
  /** The light of the hour on what falls (not on what glows by itself). */
  private readonly lit = { value: new THREE.Color(1, 1, 1) };

  constructor(private readonly scene: THREE.Scene) {}

  /** Called on a lightning strike with the distance to it (for the sound). */
  onThunder(cb: (dist: number) => void): void {
    this.thunderCb = cb;
  }

  /** The current spell for a realm at a universe time, and how far into it (0…1 fade). */
  spellOf(realm: Realm, time: number): { spell: Spell; k: number } {
    const climate = CLIMATE[realm.def.id];
    if (!climate) return { spell: CLEAR, k: 0 };
    const slot = Math.floor(time / SPELL);
    const into = time - slot * SPELL;
    const total = climate.spells.reduce((s, [, w]) => s + w, 0);
    let roll = hash(realm.def.seed, slot) * total;
    let spell = climate.spells[0][0];
    for (const [s, w] of climate.spells) {
      if ((roll -= w) < 0) {
        spell = s;
        break;
      }
    }
    const k = THREE.MathUtils.smoothstep(into, 0, 35) * (1 - THREE.MathUtils.smoothstep(into, SPELL - 35, SPELL));
    return { spell, k };
  }

  /** `within`: the realm the camera is under the sea or the ground in, if it is. */
  update(dt: number, time: number, camera: THREE.Camera, realms: readonly Realm[], night: number, scene: THREE.Scene, within: Realm | null = null): void {
    // Each realm's weather covers the country around it too.
    let here: Realm | null = within;
    let near = 420;
    for (const r of within ? [] : realms) {
      if (r.def.place && (r.def.place !== 'sky' || camera.position.y < r.center.y - 150)) continue;
      const d = Math.hypot(r.center.x - camera.position.x, r.center.z - camera.position.z) - r.radius;
      if (d < near && camera.position.y < r.center.y + 420) {
        near = d;
        here = r;
      }
    }
    this.realm = here;
    const target: Partial<Record<Layer, number>> = {};
    let windT = 0.2;
    let fogT = 0;
    let thunder = false;
    this.label = '';
    if (here) {
      const climate = CLIMATE[here.def.id];
      const { spell, k } = this.spellOf(here, time);
      for (const [l, v] of Object.entries(climate?.always ?? {})) target[l as Layer] = v;
      for (const [l, v] of Object.entries(climate?.night ?? {})) target[l as Layer] = Math.max(target[l as Layer] ?? 0, v * night);
      for (const [l, v] of Object.entries(spell.layers)) target[l as Layer] = Math.max(target[l as Layer] ?? 0, v * k);
      windT = THREE.MathUtils.lerp(0.25, spell.wind, k);
      fogT = spell.fog * k;
      thunder = !!spell.thunder && k > 0.6;
      this.label = k > 0.5 ? spell.name : spell === CLEAR || k < 0.15 ? 'Clear' : `${spell.name} (passing)`;
    }
    wind.target = windT;
    const day = (1 - night) * (1 - this.gloom);
    this.lit.value.setRGB(0.3 + day * 0.7, 0.34 + day * 0.66, 0.44 + day * 0.56);
    this.phase.value = (this.phase.value + dt / ROUND) % 1;
    // Ease the fog and how much falls, so walking between realms is smooth.
    this.fog += (fogT - this.fog) * Math.min(1, dt * 0.5);
    if (scene.fog instanceof THREE.FogExp2) {
      // The air is thinner higher up, so a view from the sky takes in the whole land.
      scene.fog.density = (BASE_FOG + this.fog * 0.0024) / (1 + Math.max(0, camera.position.y) / 900);
    }

    for (const l of LAYERS) {
      const want = target[l] ?? 0;
      let s = this.layers.get(l);
      if (!s && want <= 0) continue;
      s ??= this.make(l);
      s.level += (want - s.level) * Math.min(1, dt * 0.8);
      if (s.level < 0.01 && want === 0) s.level = 0;
      s.mesh.geometry.instanceCount = Math.round(FALLS[l].count * s.level);
      s.mesh.visible = s.level > 0;
    }
    // Lightning: random strikes, a flash, and thunder a moment later.
    this.flash = Math.max(0, this.flash - dt * 4);
    if (thunder) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 5 + Math.random() * 14;
        this.flash = 1;
        const dist = 60 + Math.random() * 400;
        const cb = this.thunderCb;
        if (cb) setTimeout(() => cb(dist), Math.min(2500, dist * 3));
      }
    }
  }

  /** Make every kind of weather now, so the first snow or rain doesn't stop to build its shader. */
  prepare(): void {
    for (const l of LAYERS) if (!this.layers.has(l)) this.make(l);
  }

  private make(l: Layer): LayerSys {
    const f = FALLS[l];
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: f.count * 4 }, () => Math.random()), 4));
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: FALL_VERTEX,
      fragmentShader: FALL_FRAGMENT,
      defines: f.light ? { LIGHT: '' } : {},
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uBox: { value: new THREE.Vector3(...f.box) },
        uGo: { value: new THREE.Vector3(...f.go) },
        uKind: { value: new THREE.Vector4(f.lift, f.differ, f.waver, f.streak?.[0] ?? 0) },
        uSize: { value: new THREE.Vector3(f.size[0], f.size[1], f.streak?.[1] ?? 1) },
        uColor: { value: new THREE.Vector4(...f.color) },
        uDot: { value: f.light ? this.lightTex : this.tex },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      blending: f.light ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.uniforms['uPhase'] = this.phase;
    mat.uniforms['uLit'] = this.lit;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.scene.add(mesh);
    const s: LayerSys = { mesh, level: 0 };
    this.layers.set(l, s);
    return s;
  }

  dispose(): void {
    for (const { mesh } of this.layers.values()) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.layers.clear();
    this.tex.dispose();
    this.lightTex.dispose();
  }
}
