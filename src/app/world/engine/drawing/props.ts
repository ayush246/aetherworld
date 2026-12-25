/**
 * Props the tribes gather from and build with: trees and stumps, rocks, lumber and stone
 * piles, sacks, crates, barrels, watchtowers. From KayKit Medieval Hexagon Pack by Kay
 * Lousberg (www.kaylousberg.com), CC0 1.0, merged by tools/props.mjs into one file whose
 * top-level nodes are named after the source models.
 *
 * Each prop becomes a list of parts (geometry with its node transform baked in, plus a
 * material), ready for InstancedMesh. Without the file, simple shapes stand in.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface PropPart {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

const props = new Map<string, PropPart[]>();

/** Every attribute as plain, de-normalised Float32. */
export function floats(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name);
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
    g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return g;
}
let loading: Promise<boolean> | null = null;

export function loadProps(url = '/models/props/props.glb'): Promise<boolean> {
  loading ??= (async () => {
    try {
      const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      g.scene.updateMatrixWorld(true);
      for (const node of g.scene.children) {
        const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
        const parts: PropPart[] = [];
        node.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          // gltfpack stores positions as quantized integers (undone by the node transform); bake
          // that transform in, which needs plain floats or every vertex rounds to nothing.
          const geo = floats(m.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
          geo.computeBoundingSphere();
          const mat = Array.isArray(m.material) ? m.material[0] : m.material;
          mat.userData['shared'] = true;
          geo.userData['shared'] = true;
          parts.push({ geo, mat });
        });
        if (parts.length) props.set(node.name, parts);
      }
      return props.size > 0;
    } catch (e) {
      console.warn('Props unavailable; using simple shapes.', e);
      return false;
    }
  })();
  return loading;
}

const fallbackMat = new Map<number, THREE.Material>();
function flat(color: number, emissive = 0): THREE.Material {
  const key = color * 31 + emissive;
  let m = fallbackMat.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, emissive, emissiveIntensity: emissive ? 1.5 : 0 });
    m.userData['shared'] = true;
    fallbackMat.set(key, m);
  }
  return m;
}

/** Stand-ins at the KayKit models' scale (a tree is about 1.1 units tall). */
function fallback(name: string): PropPart[] {
  if (name.startsWith('tree_single') && name.endsWith('_cut')) return [{ geo: new THREE.CylinderGeometry(0.08, 0.1, 0.2, 7).translate(0, 0.1, 0), mat: flat(0x6b4a2e) }];
  if (name.startsWith('tree_single'))
    return [
      { geo: new THREE.CylinderGeometry(0.05, 0.07, 0.4, 6).translate(0, 0.2, 0), mat: flat(0x6b4a2e) },
      { geo: new THREE.ConeGeometry(0.3, 0.8, 7).translate(0, 0.7, 0), mat: flat(0x3f7a3a) },
    ];
  if (name.startsWith('rock')) return [{ geo: new THREE.DodecahedronGeometry(0.18, 0).scale(1, 0.7, 1).translate(0, 0.1, 0), mat: flat(0x7a7a80) }];
  if (name === 'resource_lumber') return [{ geo: new THREE.BoxGeometry(0.6, 0.2, 0.3).translate(0, 0.1, 0), mat: flat(0x8a5a32) }];
  if (name === 'resource_stone') return [{ geo: new THREE.DodecahedronGeometry(0.2, 0).translate(0, 0.14, 0), mat: flat(0x8a8a90) }];
  if (name.startsWith('building_tower'))
    return [
      { geo: new THREE.CylinderGeometry(0.38, 0.45, 1.8, 8).translate(0, 0.9, 0), mat: flat(0x8a8478) },
      { geo: new THREE.ConeGeometry(0.5, 0.5, 8).translate(0, 2, 0), mat: flat(0x8a3a32) },
    ];
  if (name === 'sack') return [{ geo: new THREE.SphereGeometry(0.06, 8, 6).scale(1, 0.8, 1.3).translate(0, 0.04, 0), mat: flat(0xc8b48a) }];
  if (name === 'barrel') return [{ geo: new THREE.CylinderGeometry(0.09, 0.09, 0.2, 10).translate(0, 0.1, 0), mat: flat(0x7a5232) }];
  if (name.startsWith('crate')) return [{ geo: new THREE.BoxGeometry(0.14, 0.14, 0.14).translate(0, 0.07, 0), mat: flat(0x9a7044) }];
  return [{ geo: new THREE.BoxGeometry(0.2, 0.2, 0.2).translate(0, 0.1, 0), mat: flat(0xaaaaaa) }];
}

export function prop(name: string): PropPart[] {
  let p = props.get(name);
  if (!p) {
    p = fallback(name);
    for (const x of p) x.geo.userData['shared'] = true;
    props.set(name, p);
  }
  return p;
}
