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
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

/** What a part of a prop is made of, told from the colour its maker gave it. */
export type Stuff = 'stone' | 'plaster' | 'wood' | 'colour' | 'roof';

function stuffOf(r: number, g: number, b: number, height: number): Stuff {
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const strong = most > 0 ? (most - least) / most : 0;
  if (strong < 0.22) return most > 0.8 ? 'plaster' : 'stone';
  // Browns: red leads, green follows, blue is last.
  if (r >= g && g >= b && most < 0.86 && strong < 0.78 && (r - g) / (most - least) > 0.3) return 'wood';
  return height > 0.72 ? 'roof' : 'colour';
}

const remakes = new Map<string, [Stuff, THREE.BufferGeometry][]>();

/**
 * A prop taken apart by what it is made of, to be put together again from the materials of the place
 * it stands in. The packs paint everything from one bright palette; a tower in a town of black slate
 * has to be of black slate.
 */
export function remade(name: string, material: (stuff: Stuff) => THREE.Material): PropPart[] {
  let sorted = remakes.get(name);
  if (!sorted) {
    sorted = [];
    const parts = prop(name);
    const top = Math.max(...parts.map(({ geo }) => new THREE.Box3().setFromBufferAttribute(geo.attributes['position'] as THREE.BufferAttribute).max.y));
    for (const { geo, mat } of parts) {
      const map = (mat as THREE.MeshStandardMaterial).map;
      const uv = geo.attributes['uv'];
      if (!map?.image || !uv) return prop(name);
      const image = map.image as ImageBitmap;
      const canvas = new OffscreenCanvas(image.width, image.height);
      const pen = canvas.getContext('2d')!;
      pen.drawImage(image, 0, 0);
      const pixels = pen.getImageData(0, 0, image.width, image.height).data;
      map.updateMatrix();
      const at = new THREE.Vector2();
      const faces = new Map<Stuff, number[]>();
      const count = geo.index ? geo.index.count : uv.count;
      for (let i = 0; i < count; i += 3) {
        const v = [0, 1, 2].map((k) => (geo.index ? geo.index.getX(i + k) : i + k));
        at.set(0, 0);
        let y = 0;
        for (const k of v) {
          at.x += uv.getX(k) / 3;
          at.y += uv.getY(k) / 3;
          y += geo.attributes['position'].getY(k) / 3;
        }
        at.applyMatrix3(map.matrix);
        const o = (Math.min(image.height - 1, Math.floor((at.y - Math.floor(at.y)) * image.height)) * image.width + Math.min(image.width - 1, Math.floor((at.x - Math.floor(at.x)) * image.width))) * 4;
        const stuff = stuffOf(pixels[o] / 255, pixels[o + 1] / 255, pixels[o + 2] / 255, y / top);
        const list = faces.get(stuff);
        if (list) list.push(...v);
        else faces.set(stuff, [...v]);
      }
      for (const [stuff, index] of faces) {
        const part = new THREE.BufferGeometry();
        for (const k of ['position', 'normal']) part.setAttribute(k, geo.attributes[k]);
        part.setIndex(index);
        sorted.push([stuff, part]);
      }
    }
    // One part for each stuff, however many pieces the maker built it of.
    const whole = [...new Set(sorted.map(([stuff]) => stuff))].map((stuff): [Stuff, THREE.BufferGeometry] => {
      const pieces = sorted!.filter((s) => s[0] === stuff).map((s) => s[1]);
      const geo = pieces.length > 1 ? mergeGeometries(pieces) : pieces[0];
      geo.computeBoundingSphere();
      geo.userData['shared'] = true;
      return [stuff, geo];
    });
    sorted = whole;
    remakes.set(name, sorted);
  }
  return sorted.map(([stuff, geo]) => ({ geo, mat: material(stuff) }));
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
