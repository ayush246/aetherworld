/** The plain body citizens have where there is no model for their race: a few capsules, cheap enough for crowds. */
import * as THREE from 'three';

export interface LiteRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  phase: number;
  /** Standing pelvis height and forward hunch (set by race). */
  hip: number;
  lean: number;
}

const share = <T extends THREE.BufferGeometry>(g: T): T => {
  g.userData['shared'] = true;
  return g;
};
const LITE = {
  torso: share(new THREE.CapsuleGeometry(0.2, 0.42, 3, 8)),
  head: share(new THREE.SphereGeometry(0.15, 10, 8)),
  limb: share(new THREE.CapsuleGeometry(0.06, 0.42, 3, 6).translate(0, -0.27, 0)),
  leg: share(new THREE.CapsuleGeometry(0.075, 0.6, 3, 6).translate(0, -0.36, 0)),
  band: share(new THREE.TorusGeometry(0.21, 0.02, 4, 16).rotateX(Math.PI / 2)),
};

export function buildLite(cloth: number, skin: number, accent: number): LiteRig {
  const clothM = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.85 });
  const skinM = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6 });
  const accM = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: 2.2 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.92;
  root.add(body);
  const torso = new THREE.Mesh(LITE.torso, clothM);
  torso.position.y = 0.3;
  torso.castShadow = true;
  body.add(torso);
  const band = new THREE.Mesh(LITE.band, accM);
  band.position.y = 0.12;
  body.add(band);
  const head = new THREE.Mesh(LITE.head, skinM);
  head.position.y = 0.78;
  head.castShadow = true;
  body.add(head);
  const mk = (geo: THREE.BufferGeometry, x: number, y: number, mat: THREE.Material) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    g.add(m);
    body.add(g);
    return g;
  };
  const armL = mk(LITE.limb, -0.27, 0.56, clothM);
  const armR = mk(LITE.limb, 0.27, 0.56, clothM);
  const legL = mk(LITE.leg, -0.1, 0.02, clothM);
  const legR = mk(LITE.leg, 0.1, 0.02, clothM);
  return { root, body, head, armL, armR, legL, legR, phase: Math.random() * 6, hip: 0.92, lean: 0 };
}

export function animateLite(r: LiteRig, speed: number, dt: number, time: number, wave: number, cower: number, ride = false, laden = false): void {
  const stride = Math.min(1, speed / 5);
  const swing = Math.min(1, speed) * Math.min(0.8, 0.28 + speed * 0.08);
  r.phase += dt * (speed < 0.05 ? 4 : Math.min(15, (Math.PI * speed) / (2 * 0.8 * Math.sin(swing) * 1.15)));
  const s = Math.sin(r.phase);
  const k = 1 - Math.exp(-dt * 12);
  const quick = 1 - Math.exp(-dt * 30);
  const L = THREE.MathUtils.lerp;
  r.legL.rotation.x = L(r.legL.rotation.x, s * swing, quick);
  r.legR.rotation.x = L(r.legR.rotation.x, -s * swing, quick);
  // Both arms round whatever they carry.
  r.armL.rotation.x = L(r.armL.rotation.x, laden ? -1.15 : -s * 0.6 * stride + Math.sin(time * 2) * 0.03, k);
  const waveR = wave > 0 && !laden ? -2.4 + Math.sin(time * 9) * 0.3 : laden ? -1.15 : s * 0.6 * stride;
  r.armR.rotation.x = L(r.armR.rotation.x, waveR, k);
  r.armR.rotation.z = L(r.armR.rotation.z, wave > 0 ? 0.3 : 0, k);
  r.body.position.y = r.hip + Math.abs(Math.cos(r.phase)) * 0.05 * stride - cower * 0.1;
  r.body.rotation.x = L(r.body.rotation.x, r.lean + stride * 0.12 + cower * 0.3, k);
  r.body.rotation.z = L(r.body.rotation.z, Math.cos(r.phase) * 0.06 * swing, k);
  r.body.rotation.y = L(r.body.rotation.y, s * 0.14 * swing, k);
  // Astride a horse, or back on foot.
  r.legL.rotation.z = ride ? 0.45 : 0;
  r.legR.rotation.z = ride ? -0.45 : 0;
  if (ride) {
    r.legL.rotation.x = r.legR.rotation.x = -0.5;
    r.armL.rotation.x = r.armR.rotation.x = -0.9;
  }
}
