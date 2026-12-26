/**
 * Grown-up proportions for the KayKit bodies. As they come, their heads are nearly half of them:
 * charming, but toys next to the fighters and the houses. Each bone here gets a size of its own,
 * and the body is rebuilt around the new bones when it loads: longer legs and arms, a slimmer
 * trunk, a head a good deal smaller. The clips are adjusted the same way, so they still fit.
 */
import * as THREE from 'three';
import type { V3 } from '../drawing/shape';

/** Size of each bone's part of the body, in the bone's own directions (y runs along it). */
const SIZE: Record<string, V3> = {
  hips: [0.86, 1.05, 0.84],
  spine: [0.84, 1.15, 0.8],
  chest: [0.84, 1.1, 0.78],
  head: [0.56, 0.56, 0.56],
  upperarm: [0.84, 1.18, 0.84],
  lowerarm: [0.82, 1.18, 0.82],
  wrist: [0.78, 0.8, 0.78],
  hand: [0.78, 0.8, 0.78],
  handslot: [0.8, 0.8, 0.8],
  upperleg: [0.88, 1.85, 0.88],
  lowerleg: [0.86, 1.85, 0.86],
  foot: [0.82, 0.9, 0.82],
  toes: [0.82, 0.9, 0.82],
};
const ONE: V3 = [1, 1, 1];

/** three.js leaves the dots out of names: "upperleg.l" is "upperlegl". */
const sizeOf = (bone: string): V3 => SIZE[bone] ?? SIZE[bone.replace(/[lr]$/, '')] ?? ONE;

/** Clothes hung on a bone shrink with it. */
export function fitTo(o: THREE.Object3D, bone: string): void {
  o.scale.multiply(new THREE.Vector3(...sizeOf(bone)));
}

/** How much higher the hips are than they were; steps are longer by as much. */
export let STRIDE = 1;

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Rebuild a loaded body (its bones at rest) in the new proportions. */
export function reshape(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  const skins: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh);
  });
  const hips = scene.getObjectByName('hips');
  const toes = scene.getObjectByName('toesl');
  if (!hips || !toes) return;
  const height = (o: THREE.Object3D) => o.getWorldPosition(_v).y;
  const [hipWas, toeWas] = [height(hips), height(toes)];
  hips.traverse((o) => {
    if (o !== hips) o.position.multiply(new THREE.Vector3(...sizeOf(o.parent!.name)));
  });
  scene.updateMatrixWorld(true);
  // Feet back on the ground.
  STRIDE = (hipWas + toeWas - height(toes)) / hipWas;
  hips.position.multiplyScalar(STRIDE);
  scene.updateMatrixWorld(true);

  for (const skin of skins) {
    const { bones, boneInverses } = skin.skeleton;
    // From the packed vertex to the bone's own space, resized there, and out again to where the bone now is.
    const moves = bones.map((b, i) => new THREE.Matrix4().makeScale(...sizeOf(b.name)).multiply(boneInverses[i]).multiply(skin.bindMatrix).premultiply(b.matrixWorld));
    const turns = moves.map((m) => new THREE.Matrix3().getNormalMatrix(m));
    const g = skin.geometry;
    const at = g.attributes['position'];
    const nor = g.attributes['normal'];
    const [si, sw] = [g.attributes['skinIndex'], g.attributes['skinWeight']];
    const pos = new Float32Array(at.count * 3);
    const out = new Float32Array(at.count * 3);
    const [p, n, sum, sumN] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < at.count; i++) {
      sum.set(0, 0, 0);
      sumN.set(0, 0, 0);
      let all = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        const b = si.getComponent(i, k);
        all += w;
        sum.addScaledVector(p.fromBufferAttribute(at, i).applyMatrix4(moves[b]), w);
        sumN.addScaledVector(n.fromBufferAttribute(nor, i).applyMatrix3(turns[b]).normalize(), w);
      }
      sum.divideScalar(all || 1).toArray(pos, i * 3);
      sumN.normalize().toArray(out, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    skin.position.set(0, 0, 0);
    skin.quaternion.identity();
    skin.scale.setScalar(1);
    skin.boundingBox = skin.boundingSphere = null;
    skin.bind(new THREE.Skeleton(bones, bones.map((b) => _m.copy(b.matrixWorld).invert().clone())), new THREE.Matrix4());
  }
}

/**
 * Fit a clip to the reshaped bodies. `parents` gives each bone's parent. Only what moves the body is
 * kept: the clips also carry the rig's control bones, which would be worked out every frame for nothing.
 */
export function reshapeClip(clip: THREE.AnimationClip, parents: Map<string, string>): void {
  clip.tracks = clip.tracks.filter((t) => {
    const [bone, what] = t.name.split('.');
    if (/IK|control/.test(bone) || what === 'scale') return false;
    if (what !== 'position' || bone === 'root') return true;
    const by = bone === 'hips' ? ([STRIDE, STRIDE, STRIDE] as V3) : sizeOf(parents.get(bone) ?? '');
    // Packed tracks may hold whole numbers.
    const values = Float32Array.from(t.values);
    for (let i = 0; i < values.length; i++) values[i] *= by[i % 3];
    t.values = values;
    return true;
  });
}
