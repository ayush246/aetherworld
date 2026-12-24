/**
 * Textured terrain. Each realm has a ground texture and a rock texture (Poly Haven, CC0, made
 * into GPU-compressed KTX2 by tools/textures.mjs). The shader lays the ground on flat land and
 * the rock on slopes (projected from three sides so cliffs don't stretch), samples each at two
 * scales so repeats don't show, and uses their normal maps for surface relief. The realm's own
 * palette stays in charge of colour: textures add detail by dividing out their average colour.
 * Without the textures (old browser, failed download) the ground keeps its plain look.
 */
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import type { Theme } from './realm';
import { SURFACE_SETS, WET_COLOR, WET_ROUGHNESS, wetness } from './surfaces';

interface Layer {
  map: THREE.Texture;
  normal: THREE.Texture;
  /** Average colour (linear) of the map. */
  mean: THREE.Vector3;
}

interface Look {
  ground: string;
  rock: string;
  /** Metres one ground / rock tile covers. */
  groundTile: number;
  rockTile: number;
  /** How strongly the textures show through the palette (0 none, 1 full detail, above 1 exaggerated). */
  detail: number;
  /** Normal map strength. */
  relief: number;
}

const LOOKS: Record<Theme, Look> = {
  nexus: { ground: 'metal_plate', rock: 'dark_rock', groundTile: 7, rockTile: 9, detail: 0.7, relief: 0.6 },
  ember: { ground: 'cracked_red_ground', rock: 'dark_rock', groundTile: 9, rockTile: 10, detail: 1.35, relief: 1.1 },
  mind: { ground: 'dry_ground_01', rock: 'marble_rock_01', groundTile: 8, rockTile: 10, detail: 0.6, relief: 0.6 },
  arcane: { ground: 'leafy_grass', rock: 'mossy_rock', groundTile: 6, rockTile: 9, detail: 0.85, relief: 0.8 },
  forge: { ground: 'gravel_ground_01', rock: 'rock_face', groundTile: 6, rockTile: 10, detail: 0.85, relief: 0.9 },
  umbra: { ground: 'burned_ground_01', rock: 'dark_rock', groundTile: 8, rockTile: 10, detail: 1.1, relief: 0.9 },
  citadel: { ground: 'dry_ground_01', rock: 'rock_face', groundTile: 8, rockTile: 10, detail: 0.85, relief: 0.8 },
  mirage: { ground: 'sand_01', rock: 'rock_face', groundTile: 7, rockTile: 12, detail: 1.15, relief: 0.9 },
  circuit: { ground: 'metal_plate', rock: 'dark_rock', groundTile: 6, rockTile: 9, detail: 0.6, relief: 0.6 },
  shatter: { ground: 'snow_02', rock: 'rock_face', groundTile: 8, rockTile: 11, detail: 0.8, relief: 0.8 },
  wild: { ground: 'leafy_grass', rock: 'mossy_rock', groundTile: 5, rockTile: 9, detail: 0.95, relief: 0.9 },
};

const layers = new Map<string, Layer>();
let loading: Promise<boolean> | null = null;

/** Load every terrain texture once (needs the renderer to pick a GPU format). Resolves false on failure. */
export function loadTerrainTextures(renderer: THREE.WebGLRenderer, base = '/textures/terrain'): Promise<boolean> {
  loading ??= (async () => {
    try {
      const manifest = (await (await fetch(`${base}/manifest.json`)).json()) as { sets: Record<string, { mean: number[] }> };
      const loader = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const needed = new Set(Object.values(LOOKS).flatMap((l) => [l.ground, l.rock]));
      const fetchSet = async (id: string) => {
          const [map, normal] = await Promise.all([loader.loadAsync(`${base}/${id}_diff.ktx2`), loader.loadAsync(`${base}/${id}_nor.ktx2`)]);
          for (const t of [map, normal]) {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = aniso;
          }
          map.colorSpace = THREE.SRGBColorSpace;
          normal.colorSpace = THREE.NoColorSpace;
          const m = manifest.sets[id]?.mean ?? [0.2, 0.2, 0.2];
          layers.set(id, { map, normal, mean: new THREE.Vector3(Math.max(0.01, m[0]), Math.max(0.01, m[1]), Math.max(0.01, m[2])) });
      };
      // Buildings can do without their textures; the land is all or nothing.
      const extra = SURFACE_SETS.filter((id) => !needed.has(id)).map((id) => fetchSet(id).catch((e) => console.warn(`Texture ${id} unavailable.`, e)));
      await Promise.all([...needed].map(fetchSet));
      await Promise.all(extra);
      loader.dispose();
      return true;
    } catch (e) {
      console.warn('Terrain textures unavailable; using plain ground.', e);
      layers.clear();
      return false;
    }
  })();
  return loading;
}

/** A loaded texture set, for surfaces.ts. */
export function textureLayer(id: string): Layer | undefined {
  return layers.get(id);
}

/** True once the textures have loaded. */
export function terrainReady(): boolean {
  return layers.size > 0;
}

/**
 * Add the textured layers to a ground material (MeshStandardMaterial with vertex colours, smooth
 * normals). `extra` lets the realm add its own uniforms and fragment code (the glowing grid);
 * materials that add different code need a different `key`.
 * Returns false (material untouched) when the textures aren't loaded.
 */
export function texturedGround(mat: THREE.MeshStandardMaterial, theme: Theme, extra: (s: THREE.WebGLProgramParametersWithUniforms) => void, key = `terrain-${theme}`): boolean {
  const look = LOOKS[theme];
  const g = layers.get(look.ground);
  const r = layers.get(look.rock);
  if (!g || !r) return false;
  mat.flatShading = false;
  mat.onBeforeCompile = (s) => {
    s.uniforms['tGround'] = { value: g.map };
    s.uniforms['tGroundN'] = { value: g.normal };
    s.uniforms['tRock'] = { value: r.map };
    s.uniforms['tRockN'] = { value: r.normal };
    s.uniforms['uGroundMean'] = { value: g.mean };
    s.uniforms['uRockMean'] = { value: r.mean };
    s.uniforms['uTiles'] = { value: new THREE.Vector2(1 / look.groundTile, 1 / look.rockTile) };
    s.uniforms['uDetail'] = { value: look.detail };
    s.uniforms['uRelief'] = { value: look.relief };
    s.uniforms['uWet'] = wetness;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform sampler2D tGround, tGroundN, tRock, tRockN;
        uniform vec3 uGroundMean, uRockMean;
        uniform vec2 uTiles;
        uniform float uDetail, uRelief, uWet;
        float tRockW;
        vec3 tBlend;
        // Ground from above at two scales (the second one rotated) so the tiling doesn't show.
        vec3 groundAt(sampler2D t, vec2 xz) {
          vec2 a = xz * uTiles.x;
          vec2 b = mat2(0.8, -0.6, 0.6, 0.8) * xz * uTiles.x * 0.31 + 0.37;
          return mix(texture2D(t, a).rgb, texture2D(t, b).rgb, 0.4);
        }
        // Rock projected from the three axes, weighted by which way the surface faces.
        vec3 rockAt(sampler2D t, vec3 p) {
          vec3 s = p * uTiles.y;
          return texture2D(t, s.zy).rgb * tBlend.x + texture2D(t, s.xz).rgb * tBlend.y + texture2D(t, s.xy).rgb * tBlend.z;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 wn = normalize(vWNormal);
          tBlend = pow(abs(wn), vec3(4.0));
          tBlend /= max(1e-4, tBlend.x + tBlend.y + tBlend.z);
          // Rock takes over on slopes; a large-scale wobble keeps the edge from looking ruled.
          float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
          float wob = texture2D(tGround, vWPos.xz * 0.013).g / max(0.01, uGroundMean.g) - 1.0;
          tRockW = smoothstep(0.2, 0.42, slope + wob * 0.06);
          vec3 gd = groundAt(tGround, vWPos.xz) / uGroundMean;
          vec3 rd = rockAt(tRock, vWPos) / uRockMean;
          // Far off, the repeats would show as a grid: let the texture go.
          rd = mix(vec3(1.0), rd, smoothstep(620.0, 90.0, length(vWPos - cameraPosition)) * 0.85 + 0.15);
          vec3 detail = clamp(mix(gd, rd, tRockW), 0.0, 2.6);
          // Rock is a little darker than the land around it.
          diffuseColor.rgb *= max(mix(vec3(1.0), detail, uDetail), 0.05) * mix(1.0, 0.78, tRockW);
          ${WET_COLOR}
        }`,
      )
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WET_ROUGHNESS}`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 wn = normalize(vWNormal);
          vec2 gxz = vWPos.xz * uTiles.x;
          vec3 ng = texture2D(tGroundN, gxz).xyz * 2.0 - 1.0;
          vec3 pg = vec3(ng.x, 0.0, -ng.y);
          vec3 s = vWPos * uTiles.y;
          vec3 nx = texture2D(tRockN, s.zy).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(tRockN, s.xz).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(tRockN, s.xy).xyz * 2.0 - 1.0;
          vec3 pr = vec3(0.0, nx.y, nx.x) * tBlend.x + vec3(ny.x, 0.0, -ny.y) * tBlend.y + vec3(nz.x, nz.y, 0.0) * tBlend.z;
          // Fade the relief with distance: far away it only adds shimmer.
          float near = smoothstep(260.0, 60.0, length(vWPos - cameraPosition));
          vec3 bent = normalize(wn + mix(pg, pr, tRockW) * uRelief * near);
          normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);
        }`,
      );
    extra(s);
  };
  mat.customProgramCacheKey = () => key;
  return true;
}
