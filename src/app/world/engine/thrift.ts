/**
 * Not doing work nobody sees. The world holds thousands of objects, and by default three.js walks
 * through all of them several times a frame.
 */
import * as THREE from 'three';

let skipHidden = false;
const updateAll = THREE.Object3D.prototype.updateMatrixWorld;
THREE.Object3D.prototype.updateMatrixWorld = function (force?: boolean): void {
  if (skipHidden && !this.visible) {
    // Worked out afresh when it is next shown.
    this.matrixWorldNeedsUpdate = true;
    return;
  }
  updateAll.call(this, force);
};

/** Things with a radius of fewer pixels than this are left out: a belt or a hand 200 m away. */
const SPECK = 1.1;
const eye = new THREE.Vector3();
/** Pixels that something 1 m across covers from 1 m away. */
let pixels = 0;
const inView = THREE.Frustum.prototype.intersectsObject;
THREE.Frustum.prototype.intersectsObject = function (o: THREE.Object3D): boolean {
  const mesh = o as THREE.Mesh;
  if (skipHidden && mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) {
    const ball = mesh.geometry.boundingSphere;
    if (ball) {
      const at = o.matrixWorld.elements;
      const d = Math.hypot(at[12] - eye.x, at[13] - eye.y, at[14] - eye.z);
      // The shape may sit well away from its own origin, so count that toward its size.
      const r = (ball.radius + ball.center.length()) * o.matrixWorld.getMaxScaleOnAxis();
      if (r * pixels < SPECK * d) return false;
    }
  }
  return inView.call(this, o);
};

/** Draw without the parts of hidden things (people out of view, far realms) and without specks. */
export function drawingOnlyShown(camera: THREE.PerspectiveCamera, height: number, draw: () => void): void {
  eye.copy(camera.position);
  pixels = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  skipHidden = true;
  try {
    draw();
  } finally {
    skipHidden = false;
  }
}

const NONE: THREE.Object3D[] = [];

/**
 * Draws just the see-through things of a scene that has already been drawn this frame, so its
 * shadows and positions are up to date.
 */
export class SeeThrough {
  private readonly soft: THREE.Object3D[] = [];
  private readonly solid: THREE.Object3D[] = [];
  private readonly lights: THREE.Object3D[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  /** Find what is see-through now: `soft` things leave no depth behind, `solid` ones do. */
  collect(): void {
    this.soft.length = this.solid.length = this.lights.length = 0;
    this.scene.traverseVisible((o) => {
      if ((o as THREE.Light).isLight) this.lights.push(o);
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat?.transparent) (mat.depthWrite ? this.solid : this.soft).push(o);
    });
  }

  draw(renderer: THREE.WebGLRenderer, camera: THREE.Camera, which: 'soft' | 'solid'): void {
    const list = this[which];
    if (!list.length) return;
    // The scene itself is drawn, holding only these for the moment: with a scene of their own
    // three.js would set up their materials again each time they changed from one to the other.
    // Their children are listed separately if they belong here.
    const { scene } = this;
    const { children, background, matrixWorldAutoUpdate } = scene;
    const all = [...this.lights, ...list];
    const theirs = all.map((o) => o.children);
    for (const o of all) o.children = NONE;
    scene.children = all;
    scene.background = null;
    scene.matrixWorldAutoUpdate = false;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.shadowMap.autoUpdate = shadows;
      scene.children = children;
      scene.background = background;
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      all.forEach((o, i) => (o.children = theirs[i]));
    }
  }
}
