/**
 * Wind: tree crowns, crops and grass sway on the GPU (three-custom-shader-material patches
 * the vertex stage of the ordinary lit materials, so lighting, fog and shadows stay as they
 * are). One shared time/strength drives every swaying thing; weather changes the strength.
 */
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';

/** Shared by every swaying material. */
export const wind = {
  time: { value: 0 },
  /** 0 calm … 1 gale. Weather sets the target; the value eases toward it. */
  strength: { value: 0.35 },
  target: 0.35,
  update(t: number, dt: number): void {
    this.time.value = t;
    this.strength.value += (this.target - this.strength.value) * Math.min(1, dt * 0.4);
  },
};

/**
 * Vertex sway, in object space. `uSwayBase`/`uSwayHeight` say where the bend starts and how
 * tall the thing is; the phase comes from the instance's position, so neighbours move out of
 * step like a real canopy.
 */
const SWAY_VS = /* glsl */ `
  uniform float uWindTime;
  uniform float uWind;
  uniform float uSwayBase;
  uniform float uSwayHeight;
  uniform float uSwayAmount;
  void main() {
    vec3 p = position;
    vec2 at = vec2(0.0);
    #ifdef USE_INSTANCING
      at = instanceMatrix[3].xz;
    #endif
    float h = clamp((p.y - uSwayBase) / uSwayHeight, 0.0, 1.0);
    float bend = h * h * uSwayAmount * (0.35 + uWind * 1.4);
    float ph = dot(at, vec2(0.11, 0.07));
    float t = uWindTime;
    float gust = 0.6 + 0.4 * sin(t * 0.37 + at.x * 0.013) * sin(t * 0.23 + at.y * 0.017);
    p.x += (sin(t * 1.6 + ph) + 0.35 * sin(t * 3.7 + ph * 2.3)) * bend * gust;
    p.z += (cos(t * 1.3 + ph * 1.4) * 0.6) * bend * gust;
    p.y -= bend * bend * 0.15;
    csm_Position = p;
  }
`;

/** A swaying copy of a lit material. */
export function swayMaterial(base: THREE.MeshStandardMaterial, base0: number, height: number, amount: number): THREE.Material {
  const m = new CustomShaderMaterial({
    baseMaterial: base,
    vertexShader: SWAY_VS,
    uniforms: {
      uWindTime: wind.time,
      uWind: wind.strength,
      uSwayBase: { value: base0 },
      uSwayHeight: { value: height },
      uSwayAmount: { value: amount },
    },
  });
  return m as unknown as THREE.Material;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * A meadow of instanced grass blades. `place(i)` returns a ground point (or null to skip);
 * blades are tinted from `low` to `high` and lean a little at random.
 */
export function grassField(
  count: number,
  place: () => THREE.Vector3 | null,
  low: THREE.ColorRepresentation,
  high: THREE.ColorRepresentation,
  rand: () => number,
): THREE.InstancedMesh | null {
  // One tuft: five tapered, slightly bent blades fanned around the root, 1 unit tall. Each
  // blade is wound both ways (no back faces to go dark) and every normal points up, so the
  // tuft lights like the ground it grows from.
  const pos: number[] = [];
  const idx: number[] = [];
  const blade = [-0.07, 0, 0, 0.07, 0, 0, -0.045, 0.45, 0.03, 0.045, 0.45, 0.03, 0, 1, 0.1];
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + rand() * 0.8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ox = Math.cos(a + 1.3) * 0.12;
    const oz = Math.sin(a + 1.3) * 0.12;
    const h = 0.7 + rand() * 0.45;
    const o = pos.length / 3;
    for (let i = 0; i < blade.length; i += 3) {
      const x = blade[i];
      const y = blade[i + 1] * h;
      const z = blade[i + 2];
      pos.push(ox + x * ca - z * sa, y, oz + x * sa + z * ca);
    }
    for (const [p, q, r] of [[0, 1, 2], [1, 3, 2], [2, 3, 4]]) idx.push(o + p, o + q, o + r, o + p, o + r, o + q);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);

  const base = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const mat = swayMaterial(base, 0, 1, 0.22);
  const im = new THREE.InstancedMesh(geo, mat, count);
  const cLow = new THREE.Color(low);
  const cHigh = new THREE.Color(high);
  const c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < count; i++) {
    const at = place();
    if (!at) continue;
    _q.setFromAxisAngle(_up, rand() * Math.PI * 2);
    const tall = 0.35 + rand() * 0.55;
    _s.set(1 + rand() * 0.6, tall, 1);
    _p.copy(at).setY(at.y - 0.05);
    _m.compose(_p, _q, _s);
    im.setMatrixAt(k, _m);
    im.setColorAt(k, c.copy(cLow).lerp(cHigh, rand()));
    k++;
  }
  if (!k) {
    geo.dispose();
    return null;
  }
  im.count = k;
  im.castShadow = false;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}
