/**
 * Animal bodies: one smooth painted skin each (modelled by tools/blender/animals.py), bent by the
 * graphics card. A body has a shoulder or hip, elbow or knee, and wrist or hock on every leg, a neck, a head, a
 * tail and a spine that arches in a gallop. All a creature needs per frame is a `Pose`, so a whole
 * herd is a single draw, and its limbs never come apart at the joints.
 *
 * Without the file, animals are plain rounded shapes.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ownSurface } from '../drawing/look';
import { floats } from '../drawing/props';
import { wind } from './wind';
import { smooth } from '../maths';

/** Joints as (y, z), in metres, on a body with its feet at y 0 facing +z. */
interface Joints {
  /** Hip, knee, hock and foot; elbow and wrist for the front legs. */
  front: number[];
  back: number[];
  neck: number[];
  head: number[];
  tail: number[];
}

export interface Body {
  geo: THREE.BufferGeometry;
  joints: Joints;
  /** Height of the hips: legs this long. */
  hip: number;
}

export interface Pose {
  /** Where in the stride, radians. */
  phase: number;
  /** How far the legs swing, radians. */
  swing: number;
  /** 0 walking … 1 galloping. */
  gallop: number;
  /** How far the head is lowered, radians. */
  head: number;
  /** Bending sideways into a turn, radians. */
  turn: number;
  /** 0 standing … 1 lying down. */
  lie: number;
  /** Anything, to keep neighbours out of step. */
  seed: number;
  /** Looking aside, radians. */
  gaze: number;
}

const bodies = new Map<string, Body>();
let loading: Promise<boolean> | null = null;

export function loadCreatures(url = '/models/wild/wild.glb'): Promise<boolean> {
  loading ??= (async () => {
    try {
      const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      scene.updateMatrixWorld(true);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        bodies.set(m.name, body(floats(m.geometry).applyMatrix4(m.matrixWorld), m.userData as unknown as Joints));
      });
      return bodies.size > 0;
    } catch (e) {
      console.warn('Animal models unavailable; using simple shapes.', e);
      return false;
    }
  })();
  return loading;
}


/** Distance in the side view from (y, z) to a leg's path. */
function toLeg(leg: number[], y: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < leg.length; i += 2) {
    const [ay, az, by, bz] = leg.slice(i, i + 4);
    const t = Math.max(0, Math.min(1, ((y - ay) * (by - ay) + (z - az) * (bz - az)) / ((by - ay) ** 2 + (bz - az) ** 2)));
    best = Math.min(best, Math.hypot(y - ay - (by - ay) * t, z - az - (bz - az) * t));
  }
  return best;
}

/** Work out how much every joint moves every point: more the nearer it is to that limb. */
export function body(geo: THREE.BufferGeometry, joints: Joints): Body {
  const p = geo.attributes['position'];
  const legW = new Float32Array(p.count * 4);
  const bendW = new Float32Array(p.count * 3);
  const { front, back, neck, head, tail } = joints;
  const hip = front[0];
  const span = Math.abs(front[1] - back[1]);
  const [ay, az] = [head[0] - neck[0], head[1] - neck[1]];
  geo.computeBoundingBox();
  const end = tail[1] - geo.boundingBox!.min.z;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [df, db] = [toLeg(front, y, z), toLeg(back, y, z)];
    const leg = df < db ? front : back;
    const d = Math.min(df, db);
    const knee = leg[2];
    // The thigh blends into the body; below the belly there is nothing but leg.
    const thigh = smooth(span * 0.34, span * 0.12, d) * smooth(leg[0] * 1.04, knee * 0.98, y);
    const shank = smooth(hip * 0.27, hip * 0.19, d) * smooth(knee * 1.12, knee * 0.86, y);
    const w = Math.max(thigh, shank) * smooth(0, hip * 0.05, Math.abs(x));
    legW.set([(leg === front ? 1 : 3) + (x > 0 ? 0 : 1), w, w * smooth(knee + hip * 0.09, knee - hip * 0.09, y), w * smooth(leg[4] + hip * 0.06, leg[4] - hip * 0.06, y)], i * 4);
    const t = ((y - neck[0]) * ay + (z - neck[1]) * az) / (ay * ay + az * az);
    // Ears laid back over the neck still belong to the head.
    const ahead = Math.max(smooth(neck[1] - hip * 0.05, neck[1] + hip * 0.12, z), smooth(head[0] + hip * 0.12, head[0] + hip * 0.36, y)) * (1 - w);
    bendW.set([smooth(-0.15, 0.75, t) * ahead, smooth(0.78, 1.06, t) * ahead, smooth(0, Math.max(0.02, end * 0.75), tail[1] - z) * (1 - w)], i * 3);
  }
  geo.setAttribute('aLeg', new THREE.BufferAttribute(legW, 4));
  geo.setAttribute('aBend', new THREE.BufferAttribute(bendW, 3));
  geo.userData['shared'] = true;
  geo.computeBoundingSphere();
  return { geo, joints, hip };
}

const PLAIN: Joints = { front: [0.6, 0.3, 0.4, 0.3, 0.2, 0.3, 0, 0.3], back: [0.6, -0.3, 0.4, -0.3, 0.2, -0.3, 0, -0.3], neck: [0.7, 0.4], head: [0.8, 0.6], tail: [0.7, -0.5] };

export function creature(name: string): Body {
  let b = bodies.get(name);
  if (!b) {
    const geo = new THREE.SphereGeometry(0.4, 12, 8).scale(0.6, 0.8, 1.3).translate(0, 0.4, 0);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes['position'].count * 3).fill(0.3), 3));
    bodies.set(name, (b = body(geo, PLAIN)));
  }
  return b;
}

const VERTEX = /* glsl */ `
  attribute vec4 aLeg;
  attribute vec3 aBend;
  #ifdef USE_INSTANCING
    attribute vec4 iPose;
    attribute vec4 iMood;
  #else
    uniform vec4 iPose;
    uniform vec4 iMood;
  #endif
  uniform vec4 uFront, uBack;
  uniform vec2 uWrist, uHock, uNeck, uHead, uTail;
  uniform float uLong, uPoseTime;
  varying vec3 vFur;
  void pitch(inout vec3 p, inout vec3 n, vec2 at, float a) {
    float s = sin(a), c = cos(a);
    p.yz = at + mat2(c, s, -s, c) * (p.yz - at);
    n.yz = mat2(c, s, -s, c) * n.yz;
  }
  void yaw(inout vec3 p, inout vec3 n, float z, float a) {
    float s = sin(a), c = cos(a);
    vec2 q = mat2(c, -s, s, c) * vec2(p.x, p.z - z);
    p.xz = vec2(q.x, q.y + z);
    n.xz = mat2(c, -s, s, c) * n.xz;
  }
  void pose(inout vec3 p, inout vec3 n) {
    vFur = p;
    float swing = iPose.y, gallop = iPose.z, lie = iMood.y;
    float t = uPoseTime + iMood.z * 7.0;
    if (aLeg.y > 0.0) {
      bool fore = aLeg.x < 2.5;
      float right = mod(aLeg.x, 2.0) < 0.5 ? 1.0 : 0.0;
      // Walking, the feet fall one by one; in a gallop the hind pair pushes and the front pair reaches.
      float turn = mix(right * 0.5 + (fore ? 0.25 : 0.0), right * (fore ? 0.14 : 0.1) + (fore ? 0.55 : 0.0), gallop);
      float at = iPose.x + turn * 6.28318;
      float lift = max(0.0, -cos(at));
      lift *= lift * min(1.6, swing * 2.4);
      float hip = sin(at) * swing;
      if (fore) {
        pitch(p, n, uWrist, aLeg.w * (lift * 1.35 + lie * 0.25));
        pitch(p, n, uFront.zw, aLeg.z * (-lift * 0.75 - lie * 0.2));
        pitch(p, n, uFront.xy, aLeg.y * (hip - lie * 1.25));
      } else {
        pitch(p, n, uHock, aLeg.w * (-lift * 0.8 - lie * 1.15));
        pitch(p, n, uBack.zw, aLeg.z * (lift * 1.05 + lie * 1.3));
        pitch(p, n, uBack.xy, aLeg.y * (hip - lift * 0.12 - lie * 1.2));
      }
    } else {
      // Breathing.
      p.xy += n.xy * (0.008 + 0.006 * swing) * uFront.x * sin(t * (1.6 + swing * 5.0)) * (1.0 - aBend.y);
    }
    pitch(p, n, uTail, aBend.z * (gallop * 0.75 + swing * 0.25 + sin(t * 1.3) * 0.08 + sin(iPose.x * 2.0) * 0.1 * swing));
    yaw(p, n, uTail.y, aBend.z * (sin(t * 1.9) * 0.28 - iMood.x));
    float nod = sin(iPose.x * 2.0 + 0.6) * 0.05 * step(0.01, swing) * (1.0 + gallop);
    pitch(p, n, uHead, aBend.y * (iPose.w * 0.3 - nod * 1.4 + sin(t * 0.7) * 0.05));
    yaw(p, n, uHead.y, aBend.y * iMood.w * 0.55);
    pitch(p, n, uNeck, aBend.x * (iPose.w * 0.85 + nod + gallop * 0.18));
    yaw(p, n, uNeck.y, aBend.x * (iMood.w * 0.45 + iMood.x * 0.5));
    // The spine: arched and stretched by the gallop, bent into turns, swaying at a walk.
    float along = clamp(p.z / uLong, -1.6, 1.6);
    pitch(p, n, vec2(uFront.x, 0.0), along * gallop * 0.2 * sin(iPose.x + 1.0));
    yaw(p, n, 0.0, along * (iMood.x * 0.5 + sin(iPose.x) * swing * 0.09 * (1.0 - gallop)));
  }
`;

const FUR = /* glsl */ `
  varying vec3 vFur;
  float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float furNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(furHash(i), furHash(i + vec3(1, 0, 0)), f.x), mix(furHash(i + vec3(0, 1, 0)), furHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(furHash(i + vec3(0, 0, 1)), furHash(i + vec3(1, 0, 1)), f.x), mix(furHash(i + vec3(0, 1, 1)), furHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

type Uniforms = Record<string, { value: unknown }>;

/** The lit material of a body and the one its shadow is drawn with. `coat` tints it. */
export function creatureMaterials(b: Body, coat: THREE.ColorRepresentation = 0xffffff): { skin: THREE.MeshStandardMaterial; shade: THREE.MeshDepthMaterial; set: (p: Pose) => void } {
  const { front, back, neck, head, tail } = b.joints;
  const v2 = (a: number[], i = 0) => ({ value: new THREE.Vector2(a[i], a[i + 1]) });
  const iPose = new THREE.Vector4();
  const iMood = new THREE.Vector4();
  const uniforms: Uniforms = {
    uFront: { value: new THREE.Vector4(front[0], front[1], front[2], front[3]) },
    uBack: { value: new THREE.Vector4(back[0], back[1], back[2], back[3]) },
    uWrist: v2(front, 4),
    uHock: v2(back, 4),
    uNeck: v2(neck),
    uHead: v2(head),
    uTail: v2(tail),
    uLong: { value: Math.abs(front[1] - back[1]) * 0.6 },
    uPoseTime: wind.time,
    iPose: { value: iPose },
    iMood: { value: iMood },
  };
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, color: coat, roughness: 0.82 });
  skin.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\nvec3 posed = position;\npose(posed, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FUR}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Hair: fine streaks along the body up close, and clumps that show from further off.
        float hair = furNoise(vFur * vec3(150.0, 130.0, 34.0));
        float near = smoothstep(16.0, 4.0, length(vViewPosition));
        diffuseColor.rgb *= 0.86 + 0.28 * furNoise(vFur * vec3(26.0, 24.0, 9.0)) + (hair - 0.5) * 0.42 * near;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // The edge of the coat catches the light.
        float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        diffuseColor.rgb *= 1.0 + rim * 0.7;`,
      );
  };
  ownSurface(skin);
  skin.customProgramCacheKey = () => 'creature';
  const shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  shade.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 unused = normal;\npose(transformed, unused);');
  };
  shade.customProgramCacheKey = () => 'creature-shade';
  return {
    skin,
    shade,
    set(p) {
      iPose.set(p.phase, p.swing, p.gallop, p.head);
      iMood.set(p.turn, p.lie, p.seed, p.gaze);
    },
  };
}

/** Radians of stride per second that keep the feet from sliding at `speed` (metres a second). */
export function strideRate(hip: number, speed: number, swing: number, gallop: number): number {
  // A foot covers twice its reach on the ground and as much again in the air; a gallop flies between.
  const stride = 4 * hip * Math.sin(Math.max(0.15, swing)) * (1 + gallop * 1.1);
  return Math.min(17, (speed / stride) * Math.PI * 2);
}

/** A herd of one kind, drawn at once. Write poses with `add`, between `begin` and `end`. */
export class Herd {
  readonly mesh: THREE.InstancedMesh;
  private readonly pose: THREE.InstancedBufferAttribute;
  private readonly mood: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(readonly body: Body, private readonly room: number) {
    const geo = body.geo.clone();
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.mood = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPose', this.pose);
    geo.setAttribute('iMood', this.mood);
    const { skin, shade } = creatureMaterials(body);
    this.mesh = new THREE.InstancedMesh(geo, skin, room);
    this.mesh.customDepthMaterial = shade;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  begin(): void {
    this.n = 0;
  }

  /** False when there is no more room. */
  add(at: THREE.Matrix4, p: Pose): boolean {
    if (this.n >= this.room) return false;
    this.mesh.setMatrixAt(this.n, at);
    this.pose.setXYZW(this.n, p.phase, p.swing, p.gallop, p.head);
    this.mood.setXYZW(this.n, p.turn, p.lie, p.seed, p.gaze);
    this.n++;
    return true;
  }

  end(): void {
    this.mesh.count = this.n;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = this.pose.needsUpdate = this.mood.needsUpdate = true;
  }
}
