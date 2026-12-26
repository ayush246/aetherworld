/**
 * The texture sets of the land (terrain.ts) and of built things (surfaces.ts): Poly Haven, CC0,
 * made into GPU-compressed KTX2 by tools/textures.mjs.
 */
import * as THREE from 'three';
import { ktx2 } from './ktx2';

export interface Layer {
  map: THREE.Texture;
  normal: THREE.Texture;
  /** Average colour (linear) of the map. */
  mean: THREE.Vector3;
}

const layers = new Map<string, Layer>();
let loading: Promise<boolean> | null = null;

/**
 * Load the texture sets once (needs the renderer to pick a GPU format). Resolves false if any
 * of the `needed` ones failed; the `extra` ones may be missing.
 */
export function loadTextures(renderer: THREE.WebGLRenderer, needed: string[], extra: string[], base = '/textures/terrain'): Promise<boolean> {
  loading ??= (async () => {
    try {
      const manifest = (await (await fetch(`${base}/manifest.json`)).json()) as { sets: Record<string, { mean: number[] }> };
      const loader = ktx2(renderer);
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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
      const others = extra.filter((id) => !needed.includes(id)).map((id) => fetchSet(id).catch((e) => console.warn(`Texture ${id} unavailable.`, e)));
      await Promise.all(needed.map(fetchSet));
      await Promise.all(others);
      return true;
    } catch (e) {
      console.warn('Terrain textures unavailable; using plain ground.', e);
      layers.clear();
      return false;
    }
  })();
  return loading;
}

/** Several sets in one, a layer each, so that things with different ones can be drawn together. */
export interface Stack {
  map: THREE.CompressedArrayTexture;
  normal: THREE.CompressedArrayTexture;
  means: THREE.Vector3[];
}

/** The sets `ids`, stacked. Null if one is missing, or they aren't all of one size and format. */
export function stack(ids: readonly string[]): Stack | null {
  const sets = ids.map((id) => layers.get(id));
  if (!sets.length || sets.some((s) => !s)) return null;
  const pile = (textures: THREE.CompressedTexture[]): THREE.CompressedArrayTexture | null => {
    const [first] = textures;
    const { width, height } = first.image;
    if (!first.isCompressedTexture || textures.some((t) => t.format !== first.format || t.mipmaps.length !== first.mipmaps.length || t.image.width !== width || t.image.height !== height)) return null;
    const mipmaps = first.mipmaps.map((m, level) => {
      const size = m.data.byteLength;
      const data = new Uint8Array(size * textures.length);
      textures.forEach((t, i) => {
        const d = t.mipmaps[level].data;
        data.set(new Uint8Array(d.buffer, d.byteOffset, d.byteLength), i * size);
      });
      return { data, width: m.width, height: m.height };
    });
    const all = new THREE.CompressedArrayTexture(mipmaps, width, height, textures.length, first.format, first.type);
    all.wrapS = all.wrapT = THREE.RepeatWrapping;
    all.minFilter = first.minFilter;
    all.magFilter = first.magFilter;
    all.anisotropy = first.anisotropy;
    all.colorSpace = first.colorSpace;
    all.needsUpdate = true;
    return all;
  };
  const map = pile(sets.map((s) => s!.map as THREE.CompressedTexture));
  const normal = pile(sets.map((s) => s!.normal as THREE.CompressedTexture));
  return map && normal && { map, normal, means: sets.map((s) => s!.mean) };
}

/** A loaded texture set. */
export function textureLayer(id: string): Layer | undefined {
  return layers.get(id);
}

/** True once the textures have loaded. */
export function texturesReady(): boolean {
  return layers.size > 0;
}
