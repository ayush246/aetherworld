/**
 * Getting shaders ready before anyone is watching. A graphics driver takes 100–200 ms to build one
 * shader and the picture stands still while it does, so everything the world can show is built
 * behind the loading screen, and kept: three.js throws a shader away with the last material that
 * uses it, which for an ability's effect is every time the effect ends.
 */
import * as THREE from 'three';
import { glowMat } from './effects';
import { leafMaterial } from '../land/foliage';

type Program = NonNullable<THREE.WebGLRenderer['info']['programs']>[number];

/** Holds on to every shader built so far. Call again to include later ones. */
export class ShaderKeeper {
  private readonly kept = new WeakSet<Program>();

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  keep(): void {
    for (const p of this.renderer.info.programs ?? []) {
      if (this.kept.has(p)) continue;
      this.kept.add(p);
      p.usedTimes++;
    }
  }
}

/** One of each kind of material that abilities, summons and the Hollow make while the world runs. */
function samples(extra: readonly THREE.Material[]): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const add = (mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    group.add(m);
  };
  const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  map.needsUpdate = true;
  for (const side of [THREE.FrontSide, THREE.DoubleSide] as const) {
    for (const transparent of [false, true]) {
      for (const flatShading of [false, true]) add(new THREE.MeshStandardMaterial({ side, transparent, flatShading }));
      add(new THREE.MeshBasicMaterial({ side, transparent }));
      add(new THREE.MeshBasicMaterial({ side, transparent, map }));
    }
  }
  add(glowMat(0xffffff));
  for (const m of extra) add(m);
  // Scorch marks: colours with their own transparency.
  const faded = geo.clone();
  // They have no normals or texture coordinates, and that alone makes it another shader.
  faded.deleteAttribute('normal');
  faded.deleteAttribute('uv');
  faded.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes['position'].count * 4), 4));
  group.add(new THREE.Mesh(faded, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true })));
  // Woodland is planted as the camera comes near it, each tree in its own colour.
  for (const mat of [new THREE.MeshStandardMaterial({ flatShading: true }), leafMaterial({}, 0, 1, 0)]) {
    const painted = geo.clone();
    if (mat.vertexColors) painted.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes['position'].count * 3), 3));
    const crowns = new THREE.InstancedMesh(painted, mat, 1);
    crowns.setMatrixAt(0, new THREE.Matrix4());
    crowns.setColorAt(0, new THREE.Color(0xffffff));
    crowns.castShadow = crowns.receiveShadow = true;
    group.add(crowns);
  }
  group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial()));
  return group;
}

/**
 * Build every shader the scene needs, then draw everything once, wherever it is, so that its
 * shadows, textures and shapes are on the graphics card too.
 *
 * `target` must be the buffer the scene is really drawn into: shaders for the screen are different.
 * The samples are never disposed of: that would let go of their shaders.
 */
export async function warmShaders(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  extra: readonly THREE.Material[],
  draw: () => void,
): Promise<void> {
  const stock = samples(extra);
  scene.add(stock);
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  // The driver builds these side by side while we wait, much faster than one at a time.
  const built = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(before);
  await built;

  const changed: { o: THREE.Object3D; visible: boolean; culled: boolean }[] = [];
  scene.traverse((o) => {
    if (o.visible && !o.frustumCulled) return;
    changed.push({ o, visible: o.visible, culled: o.frustumCulled });
    o.visible = true;
    o.frustumCulled = false;
  });
  try {
    draw();
  } finally {
    for (const { o, visible, culled } of changed) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
    scene.remove(stock);
  }
}
