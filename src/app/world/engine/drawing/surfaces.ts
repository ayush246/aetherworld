/**
 * Textured surfaces for things built or grown: stone blocks, planks, plaster, roof slates, bark,
 * rock and metal plate. Like the terrain (terrain.ts), a texture only adds detail and relief: its
 * average colour is divided out, so each realm keeps its own palette.
 *
 * The shapes are plain unit boxes and library parts stretched by their instance matrices and
 * have no usable UVs, so the texture is laid on from the axis each face points along, measured
 * in metres in the piece's own space. It therefore never stretches, and it moves with the piece
 * when a house comes down.
 */
import * as THREE from 'three';
import { ownSurface } from './look';
import { stack, textureLayer, type Stack } from './textures';

export type Surface = 'blocks' | 'planks' | 'plaster' | 'slates' | 'bark' | 'rock' | 'plate';

interface Finish {
  /** Texture set in public/textures/terrain. */
  set: string;
  /** Metres one tile covers. */
  tile: number;
  detail: number;
  relief: number;
}

const FINISH: Record<Surface, Finish> = {
  blocks: { set: 'medieval_blocks_02', tile: 2.6, detail: 0.66, relief: 0.9 },
  planks: { set: 'weathered_planks', tile: 1.8, detail: 0.64, relief: 0.6 },
  plaster: { set: 'plastered_wall', tile: 3.2, detail: 0.66, relief: 0.6 },
  slates: { set: 'roof_slates_02', tile: 2.2, detail: 0.66, relief: 1 },
  bark: { set: 'bark_brown_02', tile: 1.3, detail: 0.66, relief: 1 },
  rock: { set: 'dark_rock', tile: 3.4, detail: 0.56, relief: 0.9 },
  plate: { set: 'metal_plate', tile: 2.4, detail: 0.5, relief: 0.4 },
};

/** Texture sets the surfaces need, for the loader. */
export const SURFACE_SETS = [...new Set(Object.values(FINISH).map((f) => f.set))];

/** How wet the world is where the camera is, 0…1 (rain darkens things and makes them shine). */
export const wetness = { value: 0 };

/** Wet look shared by the terrain and the surfaces: call after the colour is final. */
export const WET_COLOR = 'diffuseColor.rgb *= 1.0 - 0.38 * uWet;';
export const WET_ROUGHNESS = 'roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, uWet);';

/** What a surfaced material was given, for drawing many of them at once (flock.ts). */
export interface Finished {
  /** Which of the stacked textures. */
  layer: number;
  /** Tiles a metre, detail, relief. */
  size: THREE.Vector3;
  compile: THREE.Material['onBeforeCompile'];
}

const finishes = new WeakMap<THREE.Material, Finished>();

export function finishOf(mat: THREE.Material): Finished | null {
  const f = finishes.get(mat);
  return f?.compile === mat.onBeforeCompile ? f : null;
}

let stacked: Stack | null | undefined;
/** All surfaces' textures in one, or null if some are missing or unlike the others. */
export const stackedSurfaces = (): Stack | null => (stacked === undefined ? (stacked = stack(SURFACE_SETS)) : stacked);

/** The part of the shader that works out where on the piece we are. */
export const surfaceVertex = (shader: string): string =>
  shader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSPos;\nvarying vec3 vSX;\nvarying vec3 vSY;\nvarying vec3 vSZ;')
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        mat3 sm = mat3(modelMatrix);
        vec3 shift = vec3(0.0);
        #ifdef USE_INSTANCING
          sm = sm * mat3(instanceMatrix);
          // No two houses alike: each instance starts elsewhere on the texture.
          float sid = float(gl_InstanceID);
          shift = fract(sid * vec3(0.754877, 0.569840, 0.362437)) * 7.0;
        #endif
        #ifdef USE_BATCHING
          sm = sm * mat3(batchingMatrix);
          shift = fract(vTold.w * vec3(0.754877, 0.569840, 0.362437)) * 7.0;
        #endif
        vec3 size = vec3(length(sm[0]), length(sm[1]), length(sm[2]));
        vSPos = position * size + shift;
        mat3 sv = mat3(viewMatrix) * sm;
        vSX = sv[0] / max(size.x, 1e-5);
        vSY = sv[1] / max(size.y, 1e-5);
        vSZ = sv[2] / max(size.z, 1e-5);
      }`,
    );

/** The part that lays the texture on; `many`: each thing has a surface of its own (flock.ts). */
export const surfaceFragment = (shader: string, many: boolean): string =>
  shader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vSPos;
      varying vec3 vSX;
      varying vec3 vSY;
      varying vec3 vSZ;
      ${many
        ? `uniform mediump sampler2DArray tSurf, tSurfN;
      uniform vec3 uSurfMean[${SURFACE_SETS.length}];
      #define uSurf vFinish
      #define SURF(uv) vec3(uv, vFinish.w)
      #define SURF_MEAN uSurfMean[int(vFinish.w)]`
        : `uniform sampler2D tSurf, tSurfN;
      uniform vec3 uSurfMean;
      uniform vec3 uSurf;
      #define SURF(uv) uv
      #define SURF_MEAN uSurfMean`}
      uniform float uWet;
      int sAxis;
      vec2 softer(vec2 d) { return d * 2.0 + sign(d) * 0.0035; }
      vec2 sUv, sDx, sDy;
      // Which way to look at the piece, by the axis its face points along. On top faces and
      // roofs the courses run across the slope.
      vec2 sMap(vec3 p) {
        if (sAxis == 0) return p.zy;
        if (sAxis == 1) return p.xy;
        if (sAxis == 2) return p.zx;
        return p.xz;
      }`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        vec3 px = dFdx(vSPos);
        vec3 py = dFdy(vSPos);
        vec3 fn = abs(normalize(cross(px, py) + 1e-9));
        sAxis = fn.y > max(fn.x, fn.z) * 1.02 ? (fn.x > fn.z + 0.02 ? 2 : 3) : (fn.x > fn.z ? 0 : 1);
        sUv = sMap(vSPos) * uSurf.x;
        // A little out of focus: brushwork, not a photograph.
        sDx = sMap(px) * uSurf.x;
        sDy = sMap(py) * uSurf.x;
        vec3 d = clamp(textureGrad(tSurf, SURF(sUv), softer(sDx), softer(sDy)).rgb / SURF_MEAN, 0.0, 2.4);
        diffuseColor.rgb *= max(mix(vec3(1.0), d, uSurf.y), 0.05);
        ${WET_COLOR}
      }`,
    )
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WET_ROUGHNESS}`)
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        vec2 sn = textureGrad(tSurfN, SURF(sUv), sDx, sDy).xy * 2.0 - 1.0;
        float near = smoothstep(130.0, 30.0, length(vViewPosition));
        vec3 bend = sAxis == 0 ? vSZ * sn.x + vSY * sn.y
          : sAxis == 1 ? vSX * sn.x + vSY * sn.y
          : sAxis == 2 ? vSZ * sn.x + vSX * sn.y
          : vSX * sn.x + vSZ * sn.y;
        normal = normalize(normal + bend * uSurf.z * near);
      }`,
    );

/** Lay a texture on a material. Returns it unchanged when the textures aren't loaded. */
export function surfaced<T extends THREE.MeshStandardMaterial>(mat: T, kind: Surface, scale = 1): T {
  const f = FINISH[kind];
  const layer = textureLayer(f.set);
  if (!layer) return mat;
  const uniforms = {
    tSurf: { value: layer.map },
    tSurfN: { value: layer.normal },
    uSurfMean: { value: layer.mean },
    uSurf: { value: new THREE.Vector3(1 / (f.tile * scale), f.detail, f.relief) },
    uWet: wetness,
  };
  const compile: THREE.Material['onBeforeCompile'] = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = surfaceVertex(s.vertexShader);
    s.fragmentShader = surfaceFragment(s.fragmentShader, false);
  };
  mat.onBeforeCompile = compile;
  finishes.set(mat, { layer: SURFACE_SETS.indexOf(f.set), size: uniforms.uSurf.value, compile });
  mat.customProgramCacheKey = () => 'surfaced';
  return ownSurface(mat);
}
