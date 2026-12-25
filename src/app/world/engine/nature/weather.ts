/**
 * Weather and ambience (three.quarks particles).
 *
 * Every realm has its own sky: rain and thunderstorms over the grove and the citadel, snow
 * on Shatterpeak, ash and rising embers in the Ember Wastes, sandstorms on the Mirage,
 * drifting petals in the Mindscape, data sparks on the Circuit, fireflies after dark. The
 * weather is a pure function of universe time (no save needed): each realm rolls a new
 * spell every few minutes, fading in and out. Only the realm the camera is in emits, from
 * a box that follows the camera, so the cost stays small wherever you look.
 */
import * as THREE from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  ColorOverLife,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  Noise,
  ParticleSystem,
  RectangleEmitter,
  RenderMode,
  Vector3 as QV3,
  Vector4 as QV4,
} from 'three.quarks';
import type { Behavior, Particle } from 'three.quarks';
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

/**
 * A thin box for streaks (rain, blown sand, sparks). Long along local Z: mesh particles take
 * the emitter's rotation, and every emitter is turned so its +Z is the direction of travel.
 */
function streak(w: number, len: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, w, len);
}

/** Fade in, hold, fade out. */
const fadeInOut = () => new Gradient([[new QV3(1, 1, 1), 0], [new QV3(1, 1, 1), 1]], [[0, 0], [1, 0.15], [1, 0.75], [0, 1]]);

/**
 * Gives each new particle its velocity directly (base + random jitter, world space): the
 * emitter shapes only decide where particles start, not which way they go.
 */
class Drift implements Behavior {
  type = 'Drift';
  constructor(private readonly v: readonly [number, number, number], private readonly jitter: number) {}
  initialize(p: Particle): void {
    const j = this.jitter;
    p.velocity.set(this.v[0] + (Math.random() - 0.5) * j * 2, this.v[1] + (Math.random() - 0.5) * j, this.v[2] + (Math.random() - 0.5) * j * 2);
  }
  update(): void {}
  frameUpdate(): void {}
  toJSON(): unknown {
    return { type: this.type };
  }
  clone(): Behavior {
    return new Drift(this.v, this.jitter);
  }
  reset(): void {}
}

/** How each layer moves: base velocity and jitter. */
const DRIFT: Record<Layer, [readonly [number, number, number], number]> = {
  rain: [[2, -30, 0.8], 4],
  snow: [[0.8, -2.6, 0.3], 0.8],
  ash: [[0.5, -1.4, 0.2], 0.5],
  embers: [[0, 1, 0], 0.6],
  petals: [[1, -1, 0.4], 0.6],
  sand: [[14, 0.3, 1], 3],
  sparks: [[0, 3.5, 0], 2],
  fireflies: [[0, 0.1, 0], 0.4],
  motes: [[0, 0.25, 0], 0.3],
};

interface LayerSys {
  sys: ParticleSystem;
  /** Particles per second at full intensity. */
  rate: number;
  /** Emitter offset from the camera. */
  offset: THREE.Vector3;
  rateGen: ConstantValue;
  level: number;
}

export class Weather {
  readonly batch = new BatchedRenderer();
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

  constructor(private readonly scene: THREE.Scene) {
    scene.add(this.batch);
  }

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

  update(dt: number, time: number, camera: THREE.Camera, realms: readonly Realm[], night: number, scene: THREE.Scene): void {
    // Each realm's weather covers the country around it too.
    let here: Realm | null = null;
    let near = 420;
    for (const r of realms) {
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
    // Ease the fog and the particle rates so walking between realms is smooth.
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
      s.rateGen.value = s.rate * s.level;
      s.sys.emitter.position.copy(camera.position).add(s.offset);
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
    this.batch.update(dt);
  }

  /** Make every kind of weather now, so the first snow or rain doesn't stop to build its shader. */
  prepare(): void {
    for (const l of LAYERS) if (!this.layers.has(l)) this.make(l);
  }

  private make(l: Layer): LayerSys {
    const additive = l === 'embers' || l === 'sparks' || l === 'fireflies' || l === 'motes';
    const mat = new THREE.MeshBasicMaterial({
      map: additive ? this.lightTex : this.tex,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      color: 0xffffff,
    });
    const col = (r: number, g: number, b: number, a = 1) => new ConstantColor(new QV4(r, g, b, a));
    const rateGen = new ConstantValue(0);
    const offset = new THREE.Vector3(0, 0, 0);
    let p: ConstructorParameters<typeof ParticleSystem>[0];
    let rate = 100;
    const box = (w: number, speed: [number, number], h = w) => new RectangleEmitter({ width: w, height: h, speed: new IntervalValue(speed[0], speed[1]) });
    switch (l) {
      case 'rain':
        rate = 2600;
        offset.set(0, 22, 0);
        p = {
          shape: box(80, [26, 34]),
          startLife: new IntervalValue(1.1, 1.6),
          startSpeed: new IntervalValue(26, 34),
          startSize: new IntervalValue(0.8, 1.2),
          startColor: col(0.7, 0.8, 1, 0.45),
          renderMode: RenderMode.Mesh,
          instancingGeometry: streak(0.025, 1.3),
          material: mat,
          behaviors: [],
        };
        break;
      case 'snow':
        rate = 900;
        offset.set(0, 16, 0);
        p = {
          shape: box(80, [2, 3.5]),
          startLife: new IntervalValue(6, 9),
          startSpeed: new IntervalValue(2, 3.5),
          startSize: new IntervalValue(0.22, 0.42),
          startColor: col(1, 1, 1, 0.95),
          material: mat,
          behaviors: [new Noise(new ConstantValue(0.4), new ConstantValue(1.2)), new ColorOverLife(fadeInOut())],
        };
        break;
      case 'ash':
        rate = 500;
        offset.set(0, 14, 0);
        p = {
          shape: box(70, [1, 2.2]),
          startLife: new IntervalValue(6, 9),
          startSpeed: new IntervalValue(1, 2.2),
          startSize: new IntervalValue(0.16, 0.32),
          startColor: col(0.22, 0.2, 0.2, 0.9),
          material: mat,
          behaviors: [new Noise(new ConstantValue(0.3), new ConstantValue(0.8)), new ColorOverLife(fadeInOut())],
        };
        break;
      case 'embers':
        rate = 160;
        offset.set(0, -6, 0);
        p = {
          shape: box(60, [0.6, 1.6]),
          startLife: new IntervalValue(3, 6),
          startSpeed: new IntervalValue(0.6, 1.6),
          startSize: new IntervalValue(0.08, 0.15),
          startColor: col(3, 1.1, 0.3, 1),
          material: mat,
          behaviors: [
            new ApplyForce(new QV3(0, 1, 0), new ConstantValue(1.2)),
            new Noise(new ConstantValue(0.6), new ConstantValue(1.6)),
            new ColorOverLife(fadeInOut()),
          ],
        };
        break;
      case 'petals':
        rate = 140;
        offset.set(0, 12, 0);
        p = {
          shape: box(60, [0.6, 1.4]),
          startLife: new IntervalValue(7, 11),
          startSpeed: new IntervalValue(0.6, 1.4),
          startSize: new IntervalValue(0.28, 0.45),
          startColor: col(1.2, 0.55, 1.05, 0.95),
          material: mat,
          behaviors: [new ApplyForce(new QV3(1, 0, 0.3), new ConstantValue(0.6)), new Noise(new ConstantValue(0.5), new ConstantValue(1.4)), new ColorOverLife(fadeInOut())],
        };
        break;
      case 'sand':
        rate = 2200;
        offset.set(-30, 3, 0);
        p = {
          shape: box(70, [10, 16], 10),
          startLife: new IntervalValue(2.5, 4),
          startSpeed: new IntervalValue(10, 16),
          startSize: new IntervalValue(0.6, 1.1),
          startColor: col(0.85, 0.7, 0.45, 0.6),
          renderMode: RenderMode.Mesh,
          instancingGeometry: streak(0.03, 0.7),
          material: mat,
          behaviors: [new Noise(new ConstantValue(0.4), new ConstantValue(2)), new ColorOverLife(fadeInOut())],
        };
        break;
      case 'sparks':
        rate = 120;
        offset.set(0, -4, 0);
        p = {
          shape: box(60, [2, 5]),
          startLife: new IntervalValue(1.2, 2.4),
          startSpeed: new IntervalValue(2, 5),
          startSize: new IntervalValue(0.6, 1),
          startColor: col(1.3, 2.4, 0.4, 1),
          renderMode: RenderMode.Mesh,
          instancingGeometry: streak(0.03, 0.5),
          material: mat,
          behaviors: [new ColorOverLife(fadeInOut())],
        };
        break;
      case 'fireflies':
        rate = 45;
        offset.set(0, -3, 0);
        p = {
          shape: box(60, [0.1, 0.4]),
          startLife: new IntervalValue(5, 9),
          startSpeed: new IntervalValue(0.1, 0.4),
          startSize: new IntervalValue(0.22, 0.34),
          startColor: col(3.2, 5.2, 1.2, 1),
          material: mat,
          behaviors: [new Noise(new ConstantValue(0.35), new ConstantValue(1.2)), new ColorOverLife(fadeInOut())],
        };
        break;
      case 'motes':
        rate = 60;
        offset.set(0, -2, 0);
        p = {
          shape: box(60, [0.2, 0.6]),
          startLife: new IntervalValue(6, 10),
          startSpeed: new IntervalValue(0.2, 0.6),
          startSize: new IntervalValue(0.12, 0.22),
          startColor: col(1.8, 1.4, 3.2, 0.8),
          material: mat,
          behaviors: [new Noise(new ConstantValue(0.25), new ConstantValue(0.8)), new ColorOverLife(fadeInOut())],
        };
        break;
    }
    const [dv, dj] = DRIFT[l];
    const sys = new ParticleSystem({ ...p, behaviors: [new Drift(dv, dj), ...(p.behaviors ?? [])], duration: 1, looping: true, worldSpace: true, emissionOverTime: rateGen });
    // RectangleEmitter shoots along local +Z: point it the right way.
    if (l === 'rain' || l === 'snow' || l === 'ash' || l === 'petals') sys.emitter.rotation.x = Math.PI / 2; // down
    else if (l === 'sand') sys.emitter.rotation.y = Math.PI / 2; // sideways (+x)
    else sys.emitter.rotation.x = -Math.PI / 2; // up
    this.scene.add(sys.emitter);
    this.batch.addSystem(sys);
    // The system keeps its own copy of the rate generator: drive that one.
    const live = sys.emissionOverTime instanceof ConstantValue ? sys.emissionOverTime : rateGen;
    sys.emissionOverTime = live;
    const s: LayerSys = { sys, rate, offset, rateGen: live, level: 0 };
    this.layers.set(l, s);
    return s;
  }

  dispose(): void {
    for (const s of this.layers.values()) {
      this.batch.deleteSystem(s.sys);
      s.sys.dispose();
      s.sys.emitter.removeFromParent();
    }
    this.layers.clear();
    this.batch.removeFromParent();
    this.tex.dispose();
    this.lightTex.dispose();
  }
}
