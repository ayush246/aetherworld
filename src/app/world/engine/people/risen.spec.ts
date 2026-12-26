import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { freeBones } from './risen';

function body(): THREE.Group {
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  const geometry = new THREE.BoxGeometry();
  const n = geometry.attributes['position'].count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
  const skin = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(bone, skin);
  skin.bind(new THREE.Skeleton([bone]));
  return root;
}
const skeletonOf = (root: THREE.Object3D) => (root.children.find((o) => (o as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh).skeleton;

describe('a discarded body', () => {
  it('gives back its bone texture, and leaves its model and its fellows theirs', () => {
    const model = body();
    const [gone, fellow] = [clone(model), clone(model)];
    for (const b of [model, gone, fellow]) skeletonOf(b).computeBoneTexture();
    let freed = 0;
    skeletonOf(gone).boneTexture!.addEventListener('dispose', () => freed++);
    freeBones(gone);
    expect(freed).toBe(1);
    expect(skeletonOf(gone).boneTexture).toBeNull();
    expect(skeletonOf(model).boneTexture).not.toBeNull();
    expect(skeletonOf(fellow).boneTexture).not.toBeNull();
  });
});
