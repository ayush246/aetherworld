/**
 * Not doing work nobody sees. The world holds thousands of objects, and by default three.js walks
 * through all of them several times a frame.
 */
import * as THREE from 'three';

let skipHidden = false;
// eslint-disable-next-line @typescript-eslint/unbound-method -- always called with its own `this`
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
const SPECK = 1.5;
const eye = new THREE.Vector3();
const middle = new THREE.Vector3();
/** Pixels that something 1 m across covers from 1 m away. */
let pixels = 0;

/** The radius in pixels of a thing whose shape fits in `ball`. */
function across(ball: THREE.Sphere, o: THREE.Object3D): number {
  return (ball.radius * o.matrixWorld.getMaxScaleOnAxis() * pixels) / middle.copy(ball.center).applyMatrix4(o.matrixWorld).distanceTo(eye);
}

/** The radius of the largest of a batch, and which version of the batch it was worked out for. */
const largest = new WeakMap<THREE.InstancedMesh, { version: number; count: number; r: number }>();

/** Whether even the largest of a batch would be a speck where the batch comes nearest. */
function allSpecks(o: THREE.InstancedMesh): boolean {
  const ball = o.geometry.boundingSphere;
  // Batches that move are few, and would have to be measured again every frame.
  if (!ball || !o.boundingSphere || o.instanceMatrix.usage !== THREE.StaticDrawUsage) return false;
  let known = largest.get(o);
  if (known?.version !== o.instanceMatrix.version || known.count !== o.count) {
    const m = o.instanceMatrix.array;
    let most = 0;
    for (let i = 0; i < o.count * 16; i += 16) most = Math.max(most, Math.hypot(m[i], m[i + 1], m[i + 2]), Math.hypot(m[i + 4], m[i + 5], m[i + 6]), Math.hypot(m[i + 8], m[i + 9], m[i + 10]));
    known = { version: o.instanceMatrix.version, count: o.count, r: (ball.radius + ball.center.length()) * most };
    largest.set(o, known);
  }
  const scale = o.matrixWorld.getMaxScaleOnAxis();
  const near = middle.copy(o.boundingSphere.center).applyMatrix4(o.matrixWorld).distanceTo(eye) - o.boundingSphere.radius * scale;
  return near > 0 && known.r * scale * pixels < SPECK * near;
}

// eslint-disable-next-line @typescript-eslint/unbound-method -- always called with its own `this`
const inView = THREE.Frustum.prototype.intersectsObject;
THREE.Frustum.prototype.intersectsObject = function (o: THREE.Object3D): boolean {
  const mesh = o as THREE.Mesh;
  if (skipHidden && mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) {
    const ball = mesh.geometry.boundingSphere;
    if (ball && across(ball, o) < SPECK) return false;
  }
  if (skipHidden && (o as THREE.InstancedMesh).isInstancedMesh && allSpecks(o as THREE.InstancedMesh)) return false;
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

/** Small enough on screen that nobody could tell whether shadow in the corners behind it was left on. */
function faint(o: THREE.Mesh): boolean {
  const ball = o.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh ? o.geometry.boundingSphere : null;
  return !!ball && across(ball, o) < 9;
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

  /** Whether anything see-through also hides what is behind it. */
  get anySolid(): boolean {
    return this.solid.length > 0;
  }

  /** Find what is see-through now: `soft` things leave no depth behind, `solid` ones do. */
  collect(): void {
    this.soft.length = this.solid.length = this.lights.length = 0;
    this.scene.traverseVisible((o) => {
      if ((o as THREE.Light).isLight) this.lights.push(o);
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      // Contact shadows would blacken thin blades, so grass counts as see-through too.
      if (mat?.userData['blades']) this.soft.push(o);
      else if (mat?.transparent && !faint(o as THREE.Mesh)) (mat.depthWrite ? this.solid : this.soft).push(o);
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
