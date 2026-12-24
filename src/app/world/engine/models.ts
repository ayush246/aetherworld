/**
 * The part library: shapes for weapons, Hollow, spirit beasts, fighters, buildings and
 * landmarks, mounts, ships and trees, modelled in Blender by tools/blender/kit.py. A part is geometry only, already in
 * the frame it is attached in; the code that uses it supplies the material, glow and motion.
 * Every user keeps a simple built-in shape for when the files are missing.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { floats } from './props';

const FILES = ['gear', 'places', 'land'];
const parts = new Map<string, THREE.BufferGeometry>();
let loading: Promise<boolean> | null = null;

/** Load the library once. A file that fails only costs its own parts. */
export function loadModels(base = '/models/kit'): Promise<boolean> {
  loading ??= (async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(
      FILES.map(async (f) => {
        try {
          const { scene } = await loader.loadAsync(`${base}/${f}.glb`);
          scene.updateMatrixWorld(true);
          for (const node of scene.children) {
            node.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh || parts.has(node.name)) return;
              // Packed positions are quantized integers scaled by the node: bake that in.
              const geo = floats(m.geometry).applyMatrix4(m.matrixWorld);
              geo.computeBoundingSphere();
              geo.userData['shared'] = true;
              parts.set(node.name, geo);
            });
          }
        } catch (e) {
          console.warn(`Model library ${f} unavailable; using simple shapes.`, e);
        }
      }),
    );
    return parts.size > 0;
  })();
  return loading;
}

/** A part by name, or null without the library. Shared: never dispose or modify it. */
export function model(name: string): THREE.BufferGeometry | null {
  return parts.get(name) ?? null;
}

/**
 * Adds a set of parts named `<prefix>_<key>` to `parent`, one mesh per key with its material.
 * All or nothing: returns null (adding nothing) if any part is missing. Parts that sit against
 * a bigger one pass `cast` false: their shadow would not be seen, but would cost as much.
 */
export function fit<K extends string>(parent: THREE.Object3D, prefix: string, mats: Record<K, THREE.Material>, cast = true): Record<K, THREE.Mesh> | null {
  const out = {} as Record<K, THREE.Mesh>;
  for (const key of Object.keys(mats) as K[]) {
    const geo = model(`${prefix}_${key}`);
    if (!geo) return null;
    out[key] = new THREE.Mesh(geo, mats[key]);
    out[key].castShadow = cast;
  }
  parent.add(...(Object.values(out) as THREE.Mesh[]));
  return out;
}
