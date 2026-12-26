/** What the Hollow are made of: black glass with burning edges round a red core. Shared by all of them. */
import * as THREE from 'three';
import { model } from '../drawing/models';

export const RED = 0xff2a4a;
export const shellMat = new THREE.MeshStandardMaterial({ color: 0x0b0b12, metalness: 0.6, roughness: 0.35, flatShading: true });
export const coreMat = new THREE.MeshStandardMaterial({ color: 0x110006, emissive: RED, emissiveIntensity: 3.2 });
const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(RED).multiplyScalar(2.2) });
for (const m of [shellMat, coreMat, edgeMat]) m.userData['shared'] = true;

const share = <T extends THREE.BufferGeometry>(g: T): T => {
  g.userData['shared'] = true;
  return g;
};

/** Simple shapes: the cores, and whole bodies when the part library is missing. */
export const G = {
  wispCore: share(new THREE.IcosahedronGeometry(0.32, 0)),
  wispShell: share(new THREE.OctahedronGeometry(0.6, 0)),
  sentBody: share(new THREE.CylinderGeometry(0.35, 0.5, 1.2, 5)),
  sentHead: share(new THREE.OctahedronGeometry(0.32, 0)),
  sentArm: share(new THREE.BoxGeometry(0.16, 0.9, 0.16).translate(0, -0.4, 0)),
  sentLeg: share(new THREE.CylinderGeometry(0.1, 0.06, 0.9, 4).translate(0, -0.45, 0)),
  bruteBody: share(new THREE.DodecahedronGeometry(1.2, 0)),
  bruteArm: share(new THREE.BoxGeometry(0.55, 1.8, 0.55).translate(0, -0.8, 0)),
  bruteFist: share(new THREE.DodecahedronGeometry(0.5, 0)),
  bruteLeg: share(new THREE.BoxGeometry(0.5, 1.2, 0.5).translate(0, -0.6, 0)),
  shard: share(new THREE.TetrahedronGeometry(0.25, 0)),
  bolt: share(new THREE.SphereGeometry(0.2, 8, 6)),
};

const edges = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
/** A piece of black glass whose creases glow. */
export function edged(geo: THREE.BufferGeometry, mat: THREE.Material = shellMat): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  let e = edges.get(geo);
  if (!e) {
    // Modelled shapes have more facets: only their sharper creases glow.
    e = share(new THREE.EdgesGeometry(geo, Object.values(G).includes(geo as never) ? 1 : 32));
    edges.set(geo, e);
  }
  m.add(new THREE.LineSegments(e, edgeMat));
  return m;
}

/** A splinter of Hollow glass. */
export const shard = (): THREE.Mesh => edged(model('hollow_shard') ?? G.shard);

/** A burning core. */
export function core(scale: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(G.wispCore, coreMat);
  m.scale.setScalar(scale);
  m.position.set(x, y, z);
  return m;
}
