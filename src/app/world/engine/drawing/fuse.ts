/**
 * Fewer, larger things to draw. Asking the graphics card to draw costs the same however small the
 * thing is, so ornaments that never move and are made of the same stuff are joined into one mesh.
 */
import * as THREE from 'three';

const _v = new THREE.Vector3();

/** What a mesh is made of and how it is drawn. Meshes that agree on it can be one. Null: leave it alone. */
function kind(m: THREE.Mesh, home: THREE.Object3D): string | null {
  if ((m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material)) return null;
  const mat = m.material;
  // Things you can see through are drawn back to front, unless they only add light.
  if (mat.transparent && mat.blending !== THREE.AdditiveBlending) return null;
  // Textured and swaying materials work from a shape's own axes and height, which joining would lose.
  if (Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')) return null;
  if (m.children.length || m.morphTargetInfluences?.length || m.geometry.drawRange.count !== Infinity || Object.keys(m.geometry.morphAttributes).length) return null;
  let made: string = mat.uuid;
  // Glows are made one by one, but many are the same.
  if (mat instanceof THREE.MeshBasicMaterial && !mat.map) made = `glow ${mat.color.toArray().map((x) => x.toFixed(4)).join()} ${mat.opacity} ${mat.side} ${mat.vertexColors} ${mat.depthWrite} ${mat.transparent} ${mat.toneMapped} ${mat.fog} ${mat.polygonOffset}`;
  // Only what stands directly in the realm is hidden from afar by itself.
  let top: THREE.Object3D = m;
  while (top.parent && top.parent !== home) top = top.parent;
  return [made, m.castShadow, m.receiveShadow, m.renderOrder, m.frustumCulled, !!top.userData['far'], !!m.userData['ground'], Object.keys(m.geometry.attributes).sort().join()].join('|');
}

/** What would show if a mesh had moved or changed. */
function look(m: THREE.Mesh): string {
  let shown = true;
  for (let o: THREE.Object3D | null = m; o; o = o.parent) shown &&= o.visible;
  const mat = m.material as THREE.MeshBasicMaterial;
  return [...m.matrixWorld.elements.map((x) => x.toFixed(4)), shown, mat.opacity, mat.color?.getHex(), (m.geometry.attributes['position'] as THREE.BufferAttribute).version].join();
}

function join(list: THREE.Mesh[], home: THREE.Object3D): THREE.BufferGeometry {
  const names = Object.keys(list[0].geometry.attributes);
  const vertices = list.reduce((n, m) => n + m.geometry.attributes['position'].count, 0);
  const out = new THREE.BufferGeometry();
  const inHome = home.matrixWorld.clone().invert();
  const index: number[] = [];
  const parts = names.map((name) => {
    const size = list[0].geometry.attributes[name].itemSize;
    return { name, size, array: new Float32Array(vertices * size) };
  });
  let base = 0;
  for (const m of list) {
    const g = m.geometry;
    const at = new THREE.Matrix4().multiplyMatrices(inHome, m.matrixWorld);
    const turn = new THREE.Matrix3().getNormalMatrix(at);
    const count = g.attributes['position'].count;
    for (const { name, size, array } of parts) {
      const from = g.attributes[name];
      for (let i = 0; i < count; i++) {
        const k = (base + i) * size;
        if (name === 'position' || name === 'normal') {
          _v.fromBufferAttribute(from, i);
          if (name === 'position') _v.applyMatrix4(at);
          else _v.applyMatrix3(turn).normalize();
          _v.toArray(array, k);
        } else for (let c = 0; c < size; c++) array[k + c] = from.getComponent(i, c);
      }
    }
    // A mirrored shape is inside out.
    const flip = at.determinant() < 0;
    const n = g.index ? g.index.count : count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map((x) => base + (g.index ? g.index.getX(x) : x));
      if (flip) index.push(a, c, b);
      else index.push(a, b, c);
    }
    base += count;
  }
  for (const { name, size, array } of parts) out.setAttribute(name, new THREE.BufferAttribute(array, size));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

/**
 * Join the meshes of `list` that stand still. `stir` moves everything that ever moves to where it
 * is at a given time, so that what does can be told from what doesn't. Returns how many draws it saved.
 */
export function fuse(home: THREE.Object3D, list: readonly THREE.Mesh[], stir: (t: number) => void): number {
  const see = (t: number): string[] => {
    stir(t);
    home.updateWorldMatrix(true, true);
    return list.map(look);
  };
  const looks = [see(1.3), see(4.9), see(11.7)];
  const groups = new Map<string, THREE.Mesh[]>();
  list.forEach((m, i) => {
    if (looks[0][i] !== looks[1][i] || looks[0][i] !== looks[2][i] || !m.visible) return;
    const k = kind(m, home);
    if (!k) return;
    const g = groups.get(k);
    if (g) g.push(m);
    else groups.set(k, [m]);
  });
  let saved = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const [first] = g;
    let top: THREE.Object3D = first;
    while (top.parent && top.parent !== home) top = top.parent;
    const one = new THREE.Mesh(join(g, home), first.material);
    one.name = 'fused';
    one.castShadow = first.castShadow;
    one.receiveShadow = first.receiveShadow;
    one.renderOrder = first.renderOrder;
    one.frustumCulled = first.frustumCulled;
    Object.assign(one.userData, first.userData);
    if (top.userData['far']) one.userData['far'] = true;
    for (const m of g) m.removeFromParent();
    home.add(one);
    saved += g.length - 1;
  }
  return saved;
}
