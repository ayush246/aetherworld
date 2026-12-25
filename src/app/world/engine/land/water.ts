/**
 * The ocean, rivers and lakes. One shader draws all three: small waves that fade with distance,
 * colour by depth (read from the land's height grid), foam where it meets the shore, a sky
 * reflection that follows the time of day, and the sun or moon glittering on it.
 */
import * as THREE from 'three';
import { SEA, SIZE, STEP, N, type Land } from './land';

/** What all water shares; landscape.ts keeps the light and time current. */
export const waterLight = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
  uDay: { value: 1 },
  uFog: { value: new THREE.Color(0x1a3048) },
  uFogDensity: { value: 0.0005 },
};

function waterMaterial(bed: THREE.Texture, sea: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...waterLight, tBed: { value: bed } },
    defines: { SEA_LEVEL: SEA.toFixed(2), WORLD: SIZE.toFixed(1), GRID: N.toFixed(1), ...(sea ? { OCEAN: 1 } : {}) },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D tBed;
      varying vec3 vW;
      varying float vBed;
      float bed(vec2 xz) { return texture2D(tBed, (xz / WORLD + 0.5) * (GRID - 1.0) / GRID + 0.5 / GRID).r; }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        #ifdef OCEAN
          // A slow swell, calm in the shallows and flat in the distance.
          float d = length(w.xz - cameraPosition.xz);
          float deep = clamp((w.y - bed(w.xz)) / 12.0, 0.0, 1.0);
          float k = deep * smoothstep(900.0, 60.0, d);
          w.y += k * (sin(w.x * 0.055 + uTime * 0.9) * 0.34 + sin(w.z * 0.072 - uTime * 1.1 + w.x * 0.02) * 0.27 + sin((w.x + w.z) * 0.13 + uTime * 1.7) * 0.1);
        #endif
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uDay, uFogDensity;
      uniform vec3 uSun, uFog;
      uniform sampler2D tBed;
      varying vec3 vW;
      float bed(vec2 xz) { return texture2D(tBed, (xz / WORLD + 0.5) * (GRID - 1.0) / GRID + 0.5 / GRID).r; }
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      // Value noise with its slope: x = height, yz = gradient.
      vec3 noised(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
        float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
        return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
          du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
      }
      void main() {
        vec3 view = cameraPosition - vW;
        float dist = length(view);
        view /= dist;
        float depth = max(0.0, vW.y - bed(vW.xz));
        #ifndef OCEAN
          if (vW.y < bed(vW.xz) - 0.4) discard;
        #endif
        // Ripples at three sizes; the small ones go first as the water recedes.
        vec2 p = vW.xz;
        vec2 g = noised(p * 0.09 + vec2(uTime * 0.22, uTime * 0.13)).yz * 0.055 * smoothstep(2600.0, 200.0, dist);
        g += noised(p * 0.31 - vec2(uTime * 0.45, -uTime * 0.3)).yz * 0.085 * smoothstep(700.0, 60.0, dist);
        g += noised(p * 1.15 + vec2(-uTime * 0.8, uTime * 0.95)).yz * 0.075 * smoothstep(170.0, 15.0, dist);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
        // The same sky the dome shows.
        vec3 r = reflect(-view, n);
        vec3 horizon = mix(vec3(0.35, 0.16, 0.12), vec3(0.09, 0.27, 0.42), clamp(uSun.y * 2.5, 0.0, 1.0));
        vec3 sky = mix(vec3(0.012, 0.018, 0.045), mix(horizon, vec3(0.035, 0.13, 0.28), smoothstep(-0.05, 0.6, r.y)), uDay);
        float lit = 0.1 + uDay * 0.9;
        float clear = exp(-depth * 0.32);
        vec3 body = mix(vec3(0.006, 0.045, 0.085), vec3(0.03, 0.21, 0.22), clear) * lit;
        vec3 col = mix(body, sky, min(fres, 0.85));
        // Sun or moon on the water.
        vec3 light = uSun.y > -0.05 ? normalize(uSun) : normalize(vec3(-uSun.x, max(0.35, -uSun.y), -0.3));
        float glint = pow(max(dot(r, light), 0.0), 240.0);
        col += mix(vec3(0.35, 0.45, 0.7) * 0.5, mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 0.95, 0.85), clamp(uSun.y * 2.0, 0.0, 1.0)) * 2.6, uDay) * glint;
        // Foam rides in and out along the shore.
        #ifdef OCEAN
          float wash = noised(p * 0.22 + uTime * 0.12).x;
          float line = depth + sin(uTime * 0.7 + wash * 5.0) * 0.35;
          float foam = smoothstep(1.5, 0.15, line) * smoothstep(0.25, 0.75, noised(p * 0.9 - uTime * 0.18).x + 0.25) * smoothstep(900.0, 200.0, dist);
        #else
          float foam = smoothstep(0.7, 0.1, depth) * 0.12 * smoothstep(400.0, 80.0, dist);
        #endif
        col = mix(col, vec3(0.62, 0.72, 0.76) * lit, foam * 0.75);
        float a = max(smoothstep(0.0, 2.2, depth) * 0.94 + smoothstep(4.0, 12.0, depth) * 0.06, foam * 0.8);
        a = mix(a, 1.0, fres * 0.6);
        a *= smoothstep(0.0, 0.25, depth);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        gl_FragColor = vec4(mix(col, uFog, fog), a);
      }`,
    transparent: true,
  });
}

/** The land's heights as a texture, for depth. */
function bedTexture(land: Land): THREE.DataTexture {
  const data = new Uint16Array(land.h.length);
  for (let k = 0; k < data.length; k++) data[k] = THREE.DataUtils.toHalfFloat(land.h[k]);
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class Water {
  private readonly sea: THREE.Mesh;

  constructor(parent: THREE.Object3D, land: Land) {
    const bed = bedTexture(land);
    // The ocean is a disc of rings around the camera: fine close by, coarse at the horizon.
    const pos: number[] = [0, 0, 0];
    const idx: number[] = [];
    const segs = 96;
    const rings = 70;
    let r = 3;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = ((j + (i % 2) * 0.5) / segs) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
      r *= 1.122;
    }
    for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = 1 + i * segs + j;
        const b = 1 + i * segs + ((j + 1) % segs);
        idx.push(a, b, a + segs, b, b + segs, a + segs);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.sea = new THREE.Mesh(geo, waterMaterial(bed, true));
    this.sea.frustumCulled = false;
    this.sea.renderOrder = -2;
    parent.add(this.sea);

    // Rivers and lakes: a sheet at the water's surface wherever there is any; the banks hide its edge.
    const mat = waterMaterial(bed, false);
    const B = 112;
    for (let bj = 0; bj < N - 1; bj += B) {
      for (let bi = 0; bi < N - 1; bi += B) {
        const at = new Map<number, number>();
        const p: number[] = [];
        const f: number[] = [];
        const vert = (k: number): number => {
          let v = at.get(k);
          if (v === undefined) {
            at.set(k, (v = p.length / 3));
            p.push((k % N) * STEP - SIZE / 2, land.water[k], Math.floor(k / N) * STEP - SIZE / 2);
          }
          return v;
        };
        for (let j = bj; j < Math.min(bj + B, N - 1); j++) {
          for (let i = bi; i < Math.min(bi + B, N - 1); i++) {
            const k = j * N + i;
            const q = [k, k + 1, k + N, k + N + 1];
            if (q.some((c) => Number.isNaN(land.water[c])) || q.every((c) => land.h[c] < SEA - 1.2)) continue;
            const [a, b, c, d] = q.map(vert);
            f.push(a, c, b, b, c, d);
          }
        }
        if (!f.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        g.setIndex(f);
        const m = new THREE.Mesh(g, mat);
        m.renderOrder = -1;
        parent.add(m);
      }
    }
  }

  update(camera: THREE.Camera): void {
    this.sea.position.set(camera.position.x, SEA, camera.position.z);
  }
}
