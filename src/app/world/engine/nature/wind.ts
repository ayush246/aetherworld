/**
 * Wind: crops sway here, crowns and grass in foliage.ts on the GPU (three-custom-shader-material patches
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
  return m;
}
