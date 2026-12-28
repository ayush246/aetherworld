/** What stands in each realm besides its villages: the towers, trees, lava, ruins and wonders that make it itself. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerNightGlow } from '../nature/daynight';
import { glowMat } from '../drawing/effects';
import { crown, leafMaterial } from './foliage';
import { ownLook } from '../drawing/look';
import { smooth } from '../maths';
import { model } from '../drawing/models';
import { runeTexture, windowTexture } from '../drawing/painted';
import { drape } from './ground';
import type { Realm, Theme } from './realm';
import { surfaced } from '../drawing/surfaces';
import { swayMaterial } from '../nature/wind';

export function scatter(me: Realm, n: number, minR: number, maxR: number, avoid = 9): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n * 8 && out.length < n; i++) {
    const a = me.rand() * Math.PI * 2;
    const r = minR + Math.sqrt(me.rand()) * (maxR - minR);
    const x = me.center.x + Math.cos(a) * r;
    const z = me.center.z + Math.sin(a) * r;
    const p = new THREE.Vector3(x, me.height(x, z), z);
    if (p.distanceTo(me.shrine) < avoid + 6) continue;
    if (p.distanceTo(me.training) < avoid) continue;
    if (me.gates.some((g) => g.pos.distanceTo(p) < avoid + 3)) continue;
    // Keep villages and castles clear, and don't pile things into each other.
    if (me.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + avoid * 0.5 + 3)) continue;
    if (me.obstacles.blocked(x, z, 1, 0.5)) continue;
    out.push(p);
  }
  return out;
}

export function instanced(me: Realm, geo: THREE.BufferGeometry, mat: THREE.Material, all: THREE.Matrix4[], shadow = true): THREE.InstancedMesh {
  // Where a venue is to stand there is nothing else. (Gone, but still counted: houses know their parts by number.)
  const mats = me.opened ? all : all.map((m) => (me.gives(m.elements[12], m.elements[14], girth(geo, m)) ? m.clone().scale(NOTHING) : m));
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  im.count = mats.length;
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  me.group.add(im);
  return im;
}

const NOTHING = new THREE.Vector3(0, 0, 0);

/** How far a shape reaches from its middle over the ground, once put in place. */
function girth(geo: THREE.BufferGeometry, m: THREE.Matrix4): number {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const e = m.elements;
  return Math.max(Math.max(-min.x, max.x) * Math.hypot(e[0], e[1], e[2]), Math.max(-min.z, max.z) * Math.hypot(e[8], e[9], e[10]));
}

export function mtx(me: Realm, p: THREE.Vector3, s: THREE.Vector3 | number, ry = me.rand() * Math.PI * 2, tilt = 0): THREE.Matrix4 {
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : s;
  return new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler((me.rand() - 0.5) * tilt, ry, (me.rand() - 0.5) * tilt)), sc);
}

export function trees(me: Realm, n: number, leaf: THREE.MeshStandardMaterial, bark: THREE.Material, minR: number): void {
  const trunk = model('tree_trunk') ?? new THREE.CylinderGeometry(0.2, 0.35, 3.4, 6).translate(0, 1.7, 0);
  const leaves = crown('tree');
  const plain = leaves ?? model('tree_crown') ?? mergeGeometries([
    new THREE.IcosahedronGeometry(2, 0).translate(0, 4.4, 0),
    new THREE.IcosahedronGeometry(1.4, 0).translate(1.2, 3.9, 0.3),
    new THREE.IcosahedronGeometry(1.3, 0).translate(-1, 4.1, -0.5),
  ]);
  const ms = scatter(me, n, minR, me.walkRadius - 4).map((p) => {
    const s = 0.7 + me.rand() * 0.7;
    // Its branches stop short of whatever stands beside it.
    const room = Math.max(0.45, Math.min(s, me.room(p.x, p.z, 4) / 2.3));
    me.obstacles.add(p.x, p.z, 0.45 * s);
    return mtx(me, p.setY(p.y - 0.2), room);
  });
  instanced(me, trunk, bark, ms);
  // Crowns sway in the wind (the trunks stay put).
  instanced(me, plain, leaves ? leafMaterial({ color: leaf.color, emissive: leaf.emissive, emissiveIntensity: leaf.emissiveIntensity }, 2.6, 4, 0.32) : swayMaterial(leaf, 2.6, 4, 0.32), ms);
}

/** A pool that lies as the land does, with a glowing edge. It keeps clear of what stands near it. */
export function pool(me: Realm, p: THREE.Vector3, size: number, edge: number, mat: THREE.Material): void {
  const r = Math.max(1.2, Math.min(size, me.room(p.x, p.z, size + 1) - 0.4));
  me.lay(p, 0, r, mat, 0.05);
  me.lay(p, r, r + 0.25, glowMat(edge, 3), 0.06);
}

export function crystals(me: Realm, n: number, color: number, minR: number, scale = 1): void {
  const geo = model('crystal') ?? new THREE.OctahedronGeometry(1, 0).scale(0.35, 1.5, 0.35).translate(0, 1.1, 0);
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.15, transparent: true, opacity: 0.9 });
  const ms: THREE.Matrix4[] = [];
  for (const c of scatter(me, n, minR, me.walkRadius - 3)) {
    me.obstacles.add(c.x, c.z, 1.1 * scale);
    const k = 2 + Math.floor(me.rand() * 4);
    for (let i = 0; i < k; i++) {
      const p = c.clone().add(new THREE.Vector3((me.rand() - 0.5) * 3, -0.3, (me.rand() - 0.5) * 3));
      p.y = me.height(p.x, p.z) - 0.3;
      ms.push(mtx(me, p, (i === 0 ? 1.4 : 0.5 + me.rand() * 0.7) * scale, undefined, 0.8));
    }
  }
  instanced(me, geo, mat, ms);
}

/**
 * How low something `size` across may drift on its way round the realm at distance `r`: over the
 * hills, over the rooftops, and rising and sinking gently between them. By its angle.
 */
export function aloft(me: Realm, r: number, size: number): (a: number) => number {
  const N = 72;
  const need = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2;
    const x = me.center.x + Math.cos(a) * r;
    const z = me.center.z + Math.sin(a) * r;
    const town = me.sites.find((s) => Math.hypot(s.x - x, s.z - z) < s.r + size + 3);
    return me.height(x, z) + size + (town ? (town.kind === 'castle' ? 20 : 9) : me.venueAt(x, z, size + 2) ? 15 : 2.4);
  });
  // Climb before the hill, not at it.
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N * 2; i++) need[(i + 1) % N] = Math.max(need[(i + 1) % N], need[i % N] - 2.2);
  for (let pass = 0; pass < 2; pass++) for (let i = N * 2; i > 0; i--) need[(i - 1) % N] = Math.max(need[(i - 1) % N], need[i % N] - 2.2);
  return (a) => {
    const t = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * N;
    const i = Math.floor(t);
    return need[i % N] + (need[(i + 1) % N] - need[i % N]) * (t - i);
  };
}

function nexus(me: Realm): void {
  const c = me.center;
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, metalness: 0.8, roughness: 0.35 });
  // Central spire.
  const spire = new THREE.Group();
  spire.position.copy(me.plaza);
  const tiers = [[6, 7, 3], [4.5, 5.5, 6], [3, 4, 10], [1.8, 2.6, 14], [0.8, 1.6, 10]];
  let y = 0;
  // The modelled spire is all five tiers in one; the lit bands are the same either way.
  const spire0 = model('spire');
  if (spire0) {
    const m = new THREE.Mesh(spire0, metal);
    m.castShadow = m.receiveShadow = true;
    spire.add(m);
  }
  for (const [r1, r2, h] of tiers) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 8), metal);
    m.position.y = y + h / 2;
    m.castShadow = m.receiveShadow = true;
    if (!spire0) spire.add(m);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r1 + 0.05, r1 + 0.05, 0.3, 8, 1, true), glowMat(0x4fd8ff, 3));
    band.position.y = y + h - 0.4;
    spire.add(band);
    y += h;
  }
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.5, 0), new THREE.MeshStandardMaterial({ color: 0xdff6ff, emissive: 0x4fd8ff, emissiveIntensity: 2.5 }));
  core.position.y = y + 5;
  core.scale.y = 1.6;
  spire.add(core);
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(5 + i * 2.5, 0.12, 6, 64), glowMat(i === 1 ? 0xffffff : 0x4fd8ff, 2));
    r.position.y = y + 5;
    spire.add(r);
    rings.push(r);
  }
  const light = new THREE.PointLight(0x4fd8ff, 120, 90, 2);
  light.position.copy(spire.position).setY(spire.position.y + y + 5);
  me.addLight(light);
  me.group.add(spire);
  me.obstacles.add(me.plaza.x, me.plaza.z, 7.3);
  me.animated.push((t) => {
    core.rotation.y = t * 0.5;
    rings.forEach((r, i) => {
      r.rotation.x = Math.sin(t * 0.3 + i) * 1.2;
      r.rotation.y = t * (0.2 + i * 0.15);
    });
  });
  // Plaza rings.
  for (const r of [12, 20, 32]) me.lay(me.plaza, r, r + 0.35, glowMat(0x4fd8ff, 1.6), 0.06);
  // City blocks with lit windows.
  const winTex = windowTexture();
  const bmat = new THREE.MeshStandardMaterial({ color: 0x252a36, metalness: 0.6, roughness: 0.5, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 1.6 });
  registerNightGlow(bmat);
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const ms: THREE.Matrix4[] = [];
  for (const p of scatter(me, 34, 48, me.walkRadius - 8, 10)) {
    const h = 6 + me.rand() * 18;
    let w = 5 + me.rand() * 6;
    let depth = w * (0.7 + me.rand() * 0.6);
    // Neighbours stand apart.
    const fit = Math.min(1, Math.max(0.5, (me.room(p.x, p.z, 9) - 0.6) / (Math.hypot(w, depth) * 0.5)));
    w *= fit;
    depth *= fit;
    const yaw = Math.atan2(p.x - c.x, p.z - c.z);
    const foot = me.low(p.x, p.z, w, depth, yaw) - 0.4;
    ms.push(new THREE.Matrix4().compose(p.clone().setY(foot), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(w, h + p.y - foot, depth)));
    const r = Math.max(w, depth) * 0.5;
    me.obstacles.add(p.x, p.z, r);
    // The door faces the plaza: residents live in these towers.
    const toPlaza = new THREE.Vector3(c.x - p.x, 0, c.z - p.z).normalize();
    const door = p.clone().addScaledVector(toPlaza, r + 1.2);
    door.y = me.height(door.x, door.z);
    me.pois.push(door.clone().addScaledVector(toPlaza, 1.5));
    me.homes.push({ door, inside: p.clone() });
  }
  instanced(me, box, bmat, ms);
  const trim = model('city_trim');
  if (trim) instanced(me, trim, metal, ms, false);
  // Lamps.
  const lampMs: THREE.Matrix4[] = [];
  const bulbMs: THREE.Matrix4[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const p = me.local(Math.cos(a) * 37, Math.sin(a) * 37);
    p.y = me.height(p.x, p.z);
    lampMs.push(mtx(me, p, 1, 0));
    bulbMs.push(mtx(me, p.clone().setY(p.y + 4.2), 1, 0));
  }
  instanced(me, new THREE.CylinderGeometry(0.08, 0.12, 4.2, 6).translate(0, 2.1, 0), metal, lampMs);
  const bulb = glowMat(0xbfefff, 3);
  registerNightGlow(bulb);
  instanced(me, new THREE.SphereGeometry(0.28, 10, 8), bulb, bulbMs, false);
  // Hovering holo-cubes.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), glowMat(0x4fd8ff, 1.2, 0.35));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color(0x9fefff).multiplyScalar(2) }));
    cube.add(edges);
    const base = me.local(Math.cos(a) * 24, Math.sin(a) * 24);
    base.y = me.plaza.y + 9;
    cube.position.copy(base);
    me.group.add(cube);
    me.animated.push((t) => {
      cube.rotation.set(t * 0.4 + i, t * 0.6, 0);
      cube.position.y = base.y + Math.sin(t + i) * 1.2;
    });
  }
}

function ember(me: Realm): void {
  const R = me.radius;
  const crater = me.local(R * 0.45, -R * 0.2);
  crater.y = me.height(crater.x, crater.z) + 0.5;
  const lava = new THREE.Mesh(new THREE.CircleGeometry(6.5, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a10, emissiveIntensity: 3.5 }));
  lava.position.copy(crater);
  me.group.add(lava);
  const pl = new THREE.PointLight(0xff5a10, 200, 70, 2);
  pl.position.copy(crater).setY(crater.y + 6);
  me.addLight(pl);
  me.emitters.push({ pos: crater.clone(), kind: 'ember', rate: 25 }, { pos: crater.clone().setY(crater.y + 2), kind: 'smoke', rate: 5 });
  me.animated.push((t) => {
    pl.intensity = 180 + Math.sin(t * 3) * 40 + Math.random() * 30;
  });
  // Basalt columns.
  const col = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
  const basalt = surfaced(new THREE.MeshStandardMaterial({ color: 0x1e1a1a, roughness: 0.9, flatShading: true }), 'rock');
  const ms: THREE.Matrix4[] = [];
  const tips: THREE.Matrix4[] = [];
  for (const c of scatter(me, 26, 20, me.walkRadius - 4)) {
    me.obstacles.add(c.x, c.z, 2.6);
    for (let i = 0; i < 4; i++) {
      const p = c.clone().add(new THREE.Vector3((me.rand() - 0.5) * 4, 0, (me.rand() - 0.5) * 4));
      p.y = me.height(p.x, p.z) - 0.5;
      const h = 2 + me.rand() * 7;
      const w = 0.6 + me.rand() * 0.5;
      ms.push(mtx(me, p, new THREE.Vector3(w, h, w), me.rand()));
      tips.push(mtx(me, p.clone().setY(p.y + h), new THREE.Vector3(w * 0.95, 0.12, w * 0.95), me.rand()));
    }
  }
  instanced(me, model('basalt') ?? col, basalt, ms);
  instanced(me, col, glowMat(0xff6a1a, 2.5), tips, false);
  // Lava pools.
  for (const p of scatter(me, 7, 25, me.walkRadius - 10, 12)) {
    pool(me, p, 2 + me.rand() * 3, 0xff4a08, new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff4a08, emissiveIntensity: 2.5 }));
    me.emitters.push({ pos: p.clone(), kind: 'ember', rate: 3 });
  }
  // Charred trees.
  trees(me, 26, new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 1, flatShading: true, emissive: 0x3a0a00, emissiveIntensity: 0.4 }), basalt, 18);
}

function mind(me: Realm): void {
  crystals(me, 36, 0xff4fd8, 16, 1.4);
  crystals(me, 20, 0xa070ff, 16, 0.9);
  // Floating shards orbiting the shrine.
  const rock = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a3a6a, roughness: 0.8, flatShading: true }), 'rock');
  const geo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(model(`rock${i % 3}`) ?? geo, rock);
    const s = 0.8 + me.rand() * 2.6;
    m.scale.set(s, s * 1.4, s);
    m.castShadow = true;
    const r = 18 + me.rand() * (me.walkRadius - 24);
    const a0 = me.rand() * Math.PI * 2;
    const h = 6 + me.rand() * 16;
    const sp = (0.03 + me.rand() * 0.05) * (me.rand() > 0.5 ? 1 : -1);
    const over = aloft(me, r, s * 1.6);
    const tipGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), glowMat(0xff4fd8, 3));
    tipGlow.position.y = -1.4;
    m.add(tipGlow);
    me.group.add(m);
    me.animated.push((t) => {
      const a = a0 + t * sp;
      m.position.set(me.center.x + Math.cos(a) * r, Math.max(me.center.y + h, over(a)) + Math.sin(t * 0.7 + i) * 1.2, me.center.z + Math.sin(a) * r);
      m.rotation.y = t * 0.2 + i;
    });
  }
  me.emitters.push({ pos: me.shrine.clone(), kind: 'mote', rate: 6 });
}

function arcane(me: Realm): void {
  trees(me, 70, new THREE.MeshStandardMaterial({ color: 0x5fb8d6, emissive: 0x2a7acf, emissiveIntensity: 0.6, roughness: 0.6, flatShading: true }), surfaced(new THREE.MeshStandardMaterial({ color: 0xd8d4e6, roughness: 0.7 }), 'bark'), 16);
  const tex = runeTexture();
  for (const p of [me.training, ...scatter(me, 4, 25, me.walkRadius - 12, 14)]) {
    // The circle lies on the ground; it is its picture that turns.
    const map = tex.clone();
    map.center.set(0.5, 0.5);
    me.lay(p, 0, 7, new THREE.MeshBasicMaterial({ map, color: new THREE.Color(0x6aa8ff).multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0.06);
    const sp = me.rand() > 0.5 ? 0.15 : -0.15;
    me.animated.push((t) => (map.rotation = t * sp));
  }
  // Orbiting rune monoliths.
  const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x3a4a6a, roughness: 0.6, metalness: 0.2 }), 'blocks');
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(model('monolith') ?? new THREE.BoxGeometry(0.9, 2.6, 0.4), stone);
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.8, 0.42), glowMat(0x8fb8ff, 3));
    m.add(rune);
    m.castShadow = true;
    me.group.add(m);
    const a0 = (i / 8) * Math.PI * 2;
    me.animated.push((t) => {
      const a = a0 + t * 0.15;
      m.position.set(me.shrine.x + Math.cos(a) * 11, me.shrine.y + 4 + Math.sin(t + i) * 0.6, me.shrine.z + Math.sin(a) * 11);
      m.rotation.y = -a;
    });
  }
  me.emitters.push({ pos: me.shrine.clone(), kind: 'mote', rate: 8 });
}

function forge(me: Realm): void {
  const steel = surfaced(new THREE.MeshStandardMaterial({ color: 0x4a4e56, metalness: 0.85, roughness: 0.4 }), 'plate');
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.7, roughness: 0.5 });
  for (const p of scatter(me, 10, 28, me.walkRadius - 10, 14)) {
    const g = new THREE.Group();
    g.rotation.y = me.rand() * Math.PI;
    const w = 7 + me.rand() * 6;
    const h = 5 + me.rand() * 6;
    g.position.copy(p).setY(me.low(p.x, p.z, w, w * 0.7, g.rotation.y) - 0.3);
    // Two overlapping circles along the long side.
    for (const s of [-1, 1]) {
      const lx = s * w * 0.18;
      me.obstacles.add(p.x + lx * Math.cos(g.rotation.y), p.z - lx * Math.sin(g.rotation.y), w * 0.4);
    }
    const body = new THREE.Mesh(model('foundry') ?? new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), steel);
    body.scale.set(w, h, w * 0.7);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const vent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.4, 0.1), glowMat(0xffa030, 3));
    vent.position.set(0, h * 0.6, w * 0.35 + 0.06);
    g.add(vent);
    const ch = 2 + Math.floor(me.rand() * 2);
    for (let k = 0; k < ch; k++) {
      const chH = 6 + me.rand() * 6;
      const chimney = new THREE.Mesh(model('smokestack') ?? new THREE.CylinderGeometry(0.75, 1, 1, 10).translate(0, 0.5, 0), dark);
      chimney.scale.set(0.8, chH, 0.8);
      const cx = (k - (ch - 1) / 2) * 2.4;
      chimney.position.set(cx, h, 0);
      chimney.castShadow = true;
      g.add(chimney);
      const top = new THREE.Vector3(cx, h + chH, 0);
      g.updateMatrixWorld(true);
      me.emitters.push({ pos: g.localToWorld(top.clone()), kind: 'smoke', rate: 3 });
    }
    me.group.add(g);
    me.pois.push(p.clone().add(new THREE.Vector3(me.rand() * 4, 0, w * 0.6)));
  }
  // Giant rotating gears.
  for (const p of scatter(me, 4, 20, me.walkRadius - 12, 14)) {
    const gear = new THREE.Group();
    const r = 3 + me.rand() * 3;
    const gear0 = model('gear');
    const ring = new THREE.Mesh(gear0 ?? new THREE.TorusGeometry(1, 0.18, 8, 32), steel);
    ring.scale.setScalar(r);
    gear.add(ring);
    for (let k = 0; !gear0 && k < 12; k++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(r * 0.25, r * 0.35, r * 0.3), steel);
      const a = (k / 12) * Math.PI * 2;
      tooth.position.set(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, 0);
      tooth.rotation.z = a;
      gear.add(tooth);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, r * 0.4, 12).rotateX(Math.PI / 2), glowMat(0xffb13b, 2.5));
    gear.add(hub);
    gear.position.copy(p).setY(p.y + r + 0.8);
    gear.rotation.y = me.rand() * Math.PI;
    gear.traverse((o) => (o.castShadow = true));
    me.group.add(gear);
    const sp = (0.3 + me.rand() * 0.4) * (me.rand() > 0.5 ? 1 : -1);
    me.animated.push((t) => (gear.rotation.z = t * sp));
  }
  // Pylons with sparking tips.
  for (const p of scatter(me, 10, 15, me.walkRadius - 4)) {
    me.obstacles.add(p.x, p.z, 0.45);
    const py = new THREE.Mesh(model('pylon') ?? new THREE.CylinderGeometry(0.15, 0.35, 7, 6), dark);
    py.position.copy(p).setY(p.y + 3.5);
    py.castShadow = true;
    me.group.add(py);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), glowMat(0x39d0ff, 3));
    tip.position.copy(p).setY(p.y + 7.2);
    me.group.add(tip);
    me.emitters.push({ pos: tip.position.clone(), kind: 'spark', rate: 2 });
  }
}

/** Outlines stand a hair off the faces they run along, or the two would flicker through each other. */
function proud(o: THREE.LineSegments): THREE.LineSegments {
  o.scale.setScalar(1.004);
  return o;
}

function umbra(me: Realm): void {
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x0c0a10, roughness: 0.15, metalness: 0.6 });
  const seam = new THREE.LineBasicMaterial({ color: new THREE.Color(0xa64dff).multiplyScalar(2.5) });
  const blade = model('obsidian') ?? new THREE.BoxGeometry(1, 1, 1);
  const bladeEdges = new THREE.EdgesGeometry(blade, 15);
  for (const p of scatter(me, 22, 16, me.walkRadius - 4)) {
    const h = 5 + me.rand() * 14;
    const w = 1.6 + me.rand() * 1.5;
    const deep = 1.2 + me.rand();
    me.obstacles.add(p.x, p.z, 1.3);
    const m = new THREE.Mesh(blade, obsidian);
    m.scale.set(w, h, deep);
    m.position.copy(p).setY(me.low(p.x, p.z, w, w) + h / 2 - 0.5);
    m.rotation.set((me.rand() - 0.5) * 0.25, me.rand() * Math.PI, (me.rand() - 0.5) * 0.25);
    m.castShadow = true;
    m.add(proud(new THREE.LineSegments(bladeEdges, seam)));
    me.group.add(m);
  }
  for (const p of scatter(me, 6, 22, me.walkRadius - 10, 12)) {
    const r = 2.5 + me.rand() * 3;
    pool(me, p, r, 0xa64dff, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    me.emitters.push({ pos: p.clone(), kind: 'mote', rate: 3 });
  }
  trees(me, 18, new THREE.MeshStandardMaterial({ color: 0x1a1022, roughness: 1, flatShading: true }), obsidian, 18);
  // Drifting dark orbs.
  for (let i = 0; i < 8; i++) {
    const o = new THREE.Mesh(new THREE.SphereGeometry(1.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    o.add(new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), glowMat(0xa64dff, 1.5, 0.35)));
    me.group.add(o);
    const a0 = me.rand() * Math.PI * 2;
    const r = 20 + me.rand() * 50;
    const over = aloft(me, r, 1.5);
    me.animated.push((t) => {
      const a = a0 + t * 0.05;
      o.position.set(me.center.x + Math.cos(a) * r, Math.max(me.center.y + 14, over(a) + 2) + Math.sin(t * 0.5 + i) * 3, me.center.z + Math.sin(a) * r);
    });
  }
}

function citadel(me: Realm): void {
  const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x8a8470, roughness: 0.85, flatShading: true }), 'blocks');
  const darkStone = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a5648, roughness: 0.9, flatShading: true }), 'blocks');
  const gold = new THREE.MeshStandardMaterial({ color: 0xd4a23a, metalness: 1, roughness: 0.3 });
  const R = me.radius;
  // Low ramparts in broken arcs around the inner keep, with towers between them.
  const wallR = R * 0.5;
  const towers = 6;
  const block = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const wallMs: THREE.Matrix4[] = [];
  const crenMs: THREE.Matrix4[] = [];
  for (let i = 0; i < towers; i++) {
    const a0 = (i / towers) * Math.PI * 2 + 0.25;
    const a1 = a0 + (Math.PI * 2) / towers - 0.5;
    for (let a = a0; a < a1; a += 0.06) {
      const p = me.local(Math.cos(a) * wallR, Math.sin(a) * wallR);
      p.y = me.height(p.x, p.z) - 0.4;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      wallMs.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(1.2, 3.2, wallR * 0.065)));
      me.obstacles.add(p.x, p.z, 1.75);
      if (Math.round(a / 0.06) % 2) crenMs.push(new THREE.Matrix4().compose(p.clone().setY(p.y + 3.2), q, new THREE.Vector3(1.2, 0.7, 0.8)));
    }
    // Tower in the gap.
    const ta = a0 - 0.25;
    const tp = me.local(Math.cos(ta) * wallR, Math.sin(ta) * wallR);
    tp.y = me.height(tp.x, tp.z) - 0.5;
    me.obstacles.add(tp.x, tp.z, 2.8);
    const tower = new THREE.Group();
    tower.position.copy(tp);
    const h = 11 + me.rand() * 5;
    const body = new THREE.Mesh(model('castle_tower') ?? new THREE.CylinderGeometry(1, 1.18, 1, 10).translate(0, 0.5, 0), stone);
    body.scale.set(2.2, h, 2.2);
    const roof = new THREE.Mesh(model('castle_roof') ?? new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0), gold);
    roof.scale.set(3, 5, 3);
    roof.position.y = h;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.25, 0.3, 10, 1, true), glowMat(0xffd86a, 3));
    band.position.y = h - 1;
    tower.add(body, roof, band);
    // Banner.
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 4.5, 1, 6), new THREE.MeshStandardMaterial({ color: 0x2a2050, emissive: 0xffd86a, emissiveIntensity: 0.25, side: THREE.DoubleSide, roughness: 0.8 }));
    banner.position.set(0, h - 3.5, 2.7);
    tower.add(banner);
    tower.traverse((o) => (o.castShadow = true));
    me.group.add(tower);
    const pos = banner.geometry.attributes['position'] as THREE.BufferAttribute;
    const base = Float32Array.from(pos.array as Float32Array);
    me.animated.push((t) => {
      for (let k = 0; k < pos.count; k++) {
        const y = base[k * 3 + 1];
        pos.setZ(k, Math.sin(t * 2.4 + y * 1.3 + i) * 0.25 * (2.25 - y) * 0.3);
      }
      pos.needsUpdate = true;
    });
  }
  instanced(me, model('castle_wall') ?? block, stone, wallMs);
  instanced(me, model('merlon') ?? block, darkStone, crenMs);
  // Giant stone swords planted in the earth.
  // Upright: point buried below ground, blade 0..12, guard, grip and pommel above.
  const swordGeo = model('stone_sword') ?? mergeGeometries([
    new THREE.ConeGeometry(0.99, 2, 4).rotateY(Math.PI / 4).scale(1, 1, 0.25).rotateX(Math.PI).translate(0, -1, 0),
    new THREE.BoxGeometry(1.4, 12, 0.35).translate(0, 6, 0),
    new THREE.BoxGeometry(5, 0.8, 0.9).translate(0, 12.4, 0),
    new THREE.CylinderGeometry(0.35, 0.35, 3, 8).translate(0, 14.3, 0),
    new THREE.SphereGeometry(0.6, 8, 6).translate(0, 16, 0),
  ]);
  const swordMs = scatter(me, 7, 20, me.walkRadius - 8, 12).map((p) => {
    me.obstacles.add(p.x, p.z, 1.1);
    return mtx(me, p.setY(p.y - 3), 0.8 + me.rand() * 0.5, undefined, 0.35);
  });
  instanced(me, swordGeo, darkStone, swordMs);
  // Braziers.
  for (const p of scatter(me, 10, 14, me.walkRadius - 6)) {
    me.obstacles.add(p.x, p.z, 0.75);
    const b = new THREE.Mesh(model('brazier') ?? new THREE.CylinderGeometry(1, 0.6, 1, 8).translate(0, 0.5, 0), gold);
    b.scale.set(0.7, 1.2, 0.7);
    b.position.copy(p);
    b.castShadow = true;
    me.group.add(b);
    const fire = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), glowMat(0xffb040, 2.5, 0.85));
    fire.position.copy(p).setY(p.y + 1.4);
    me.group.add(fire);
    me.emitters.push({ pos: fire.position.clone(), kind: 'ember', rate: 4 });
    me.animated.push((t) => fire.scale.set(1, 1 + Math.sin(t * 9 + p.x) * 0.2, 1));
  }
  trees(me, 18, new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 0.9, flatShading: true }), surfaced(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 }), 'bark'), wallR + 10);
}

function mirage(me: Realm): void {
  const mirror = ownLook(new THREE.MeshStandardMaterial({ color: 0xe8fffa, metalness: 1, roughness: 0.04, envMapIntensity: 3 }));
  const frame = new THREE.LineBasicMaterial({ color: new THREE.Color(0x33ffd1).multiplyScalar(2.5) });
  // Mirror monoliths that catch the sky.
  const slab = model('mirror') ?? new THREE.BoxGeometry(1, 1, 1);
  const slabEdges = new THREE.EdgesGeometry(slab, 15);
  for (const p of scatter(me, 22, 15, me.walkRadius - 5)) {
    const h = 4 + me.rand() * 9;
    const wide = 2 + me.rand() * 2;
    me.obstacles.add(p.x, p.z, 1.3);
    const m = new THREE.Mesh(slab, mirror);
    m.scale.set(0.4, h, wide);
    m.position.copy(p).setY(me.low(p.x, p.z, wide, wide) + h / 2 - 0.4);
    m.rotation.set((me.rand() - 0.5) * 0.15, me.rand() * Math.PI, (me.rand() - 0.5) * 0.15);
    m.castShadow = true;
    m.add(proud(new THREE.LineSegments(slabEdges, frame)));
    me.group.add(m);
  }
  // Phantom arches that shimmer in and out of existence.
  for (const p of scatter(me, 9, 22, me.walkRadius - 10, 12)) {
    const mat = glowMat(0x33ffd1, 1.6, 0.5);
    const archG = new THREE.Group();
    const r = 4 + me.rand() * 4;
    archG.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 6, 32, Math.PI), mat));
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2, 0.8), mat);
      pillar.position.set(r * s, -1, 0);
      archG.add(pillar);
    }
    archG.position.copy(p).setY(p.y + 2);
    archG.rotation.y = me.rand() * Math.PI;
    me.group.add(archG);
    const ph = me.rand() * 10;
    me.animated.push((t) => {
      const k = Math.max(0, Math.sin(t * 0.5 + ph));
      mat.opacity = k * k * 0.6;
      archG.position.y = p.y + 2 + Math.sin(t * 0.8 + ph) * 0.4;
    });
  }
  // Floating mirror shards turning slowly overhead.
  const shardGeo = new THREE.OctahedronGeometry(1, 0).scale(0.2, 1.6, 1);
  for (let i = 0; i < 18; i++) {
    const s = new THREE.Mesh(shardGeo, mirror);
    const r = 14 + me.rand() * (me.walkRadius - 20);
    const a0 = me.rand() * Math.PI * 2;
    const h = 8 + me.rand() * 14;
    s.scale.setScalar(0.8 + me.rand() * 1.6);
    const over = aloft(me, r, s.scale.x * 1.6);
    me.group.add(s);
    me.animated.push((t) => {
      const a = a0 + t * 0.04;
      s.position.set(me.center.x + Math.cos(a) * r, Math.max(me.center.y + h, over(a)) + Math.sin(t + i) * 1.5, me.center.z + Math.sin(a) * r);
      s.rotation.set(t * 0.3 + i, t * 0.5, 0);
    });
  }
  me.emitters.push({ pos: me.shrine.clone(), kind: 'mote', rate: 6 });
  for (const p of scatter(me, 5, 20, me.walkRadius - 10)) me.emitters.push({ pos: p, kind: 'mote', rate: 2 });
}

function circuit(me: Realm): void {
  const R = me.radius;
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.8, roughness: 0.35 });
  // Elevated neon racetracks with light pulses racing around them.
  const tracks: { curve: THREE.CatmullRomCurve3; speed: number }[] = [];
  [0.32, 0.55, 0.78].forEach((k, ti) => {
    const pts: THREE.Vector3[] = [];
    const n = 48;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      const wob = 1 + Math.sin(a * (3 + ti)) * 0.08;
      const x = me.center.x + Math.cos(a) * R * k * wob;
      const z = me.center.z + Math.sin(a) * R * k * wob;
      // Over the rooftops where it crosses a town.
      const town = Math.max(0, ...[...me.sites, ...me.venues].map((s) => 1 - smooth(s.r + 2, s.r + 22, Math.hypot(s.x - x, s.z - z))));
      const y = me.height(x, z) + 4 + ti * 2.5 + Math.sin(a * 2 + ti) * 2;
      pts.push(new THREE.Vector3(x, y + Math.max(0, me.height(x, z) + 13.5 + ti * 1.5 - y) * town, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    me.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.22, 6, true), glowMat(ti === 1 ? 0x39d0ff : 0xd4ff3a, 3)));
    me.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.7, 4, true), dark));
    tracks.push({ curve, speed: (0.04 + ti * 0.015) * (ti % 2 ? -1 : 1) });
    // Support struts.
    for (let j = 0; j < 16; j++) {
      const p = curve.getPointAt(j / 16);
      if ([...me.sites, ...me.venues].some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 4)) continue;
      me.props.push({ x: p.x, z: p.z, r: 0.3 });
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, p.y - me.height(p.x, p.z), 6), dark);
      strut.position.set(p.x, (p.y + me.height(p.x, p.z)) / 2, p.z);
      strut.castShadow = true;
      me.group.add(strut);
    }
  });
  const pulseGeo = new THREE.SphereGeometry(0.45, 10, 8);
  pulseGeo.scale(1, 1, 4);
  tracks.forEach((tr, ti) => {
    for (let i = 0; i < 8; i++) {
      const pulse = new THREE.Mesh(pulseGeo, glowMat(ti === 1 ? 0x9fefff : 0xf0ffa0, 4));
      me.group.add(pulse);
      const off = i / 8;
      me.animated.push((t) => {
        let u = (off + t * tr.speed) % 1;
        if (u < 0) u += 1;
        tr.curve.getPointAt(u, pulse.position);
        const ahead = tr.curve.getPointAt((u + (tr.speed > 0 ? 0.002 : 0.998)) % 1);
        pulse.lookAt(ahead);
      });
    }
  });
  // Speed gates: rings standing across the ground with chevrons pointing the way.
  for (const p of scatter(me, 10, 18, me.walkRadius - 8, 10)) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.18, 6, 32), glowMat(0xd4ff3a, 3));
    ring.position.copy(p).setY(p.y + 3.2);
    ring.rotation.y = Math.atan2(p.x - me.center.x, p.z - me.center.z) + Math.PI / 2;
    me.group.add(ring);
    const sp = 1.5 + me.rand();
    me.animated.push((t) => ring.scale.setScalar(1 + Math.max(0, Math.sin(t * sp * 3)) * 0.08));
  }
  const chev = new THREE.Shape();
  chev.moveTo(-1, 0);
  chev.lineTo(0, 1);
  chev.lineTo(1, 0);
  chev.lineTo(0.6, 0);
  chev.lineTo(0, 0.6);
  chev.lineTo(-0.6, 0);
  const chevGeo = new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2);
  const chevMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const p = me.local(Math.cos(a) * R * 0.43, Math.sin(a) * R * 0.43);
    p.y = me.height(p.x, p.z);
    const m = glowMat(0xd4ff3a, 2, 0.8);
    chevMats.push(m);
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -4;
    const c = new THREE.Mesh(drape(chevGeo.clone().scale(1.4, 1, 1.4).rotateY(-a), p.x, p.z, (x, z) => me.height(x, z), 0.06), m);
    c.userData['drape'] = true;
    c.position.copy(p);
    me.group.add(c);
  }
  me.animated.push((t) => chevMats.forEach((m, i) => (m.opacity = 0.2 + 0.8 * Math.pow(Math.max(0, Math.sin(t * 4 - i * 0.5)), 4))));
  for (const p of scatter(me, 8, 15, me.walkRadius - 4)) me.emitters.push({ pos: p.setY(p.y + 1), kind: 'spark', rate: 1.5 });
}

/** Rings that run out over the land from a point, up hill and down. */
function ripple(me: Realm, c: THREE.Vector3, reach: number): { shape(): THREE.BufferGeometry; spread(g: THREE.BufferGeometry, r: number): void } {
  const [round, out] = [56, 34];
  const cos = Array.from({ length: round + 1 }, (_, j) => Math.cos((j / round) * Math.PI * 2));
  const sin = Array.from({ length: round + 1 }, (_, j) => Math.sin((j / round) * Math.PI * 2));
  // The height of the land by distance and direction.
  const land = new Float32Array((out + 1) * (round + 1));
  for (let i = 0; i <= out; i++) for (let j = 0; j <= round; j++) land[i * (round + 1) + j] = me.height(c.x + (cos[j] * i * reach) / out, c.z - (sin[j] * i * reach) / out) - c.y;
  return {
    shape: () => {
      const g = new THREE.RingGeometry(0.9, 1, round, 1);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach * 1.3);
      return g;
    },
    spread: (g, r) => {
      const p = g.attributes['position'] as THREE.BufferAttribute;
      for (let e = 0; e < 2; e++) {
        const d = Math.min(reach, Math.max(0.1, r - 0.16 + e * 0.32));
        const u = (d / reach) * out;
        const i = Math.min(out - 1, Math.floor(u));
        for (let j = 0; j <= round; j++) {
          const a = land[i * (round + 1) + j];
          const b = land[(i + 1) * (round + 1) + j];
          p.setXYZ(e * (round + 1) + j, cos[j] * d, a + (b - a) * (u - i) + 0.07, -sin[j] * d);
        }
      }
      p.needsUpdate = true;
    },
  };
}

function shatter(me: Realm): void {
  const rock = surfaced(new THREE.MeshStandardMaterial({ color: 0x6a7080, roughness: 0.9, flatShading: true }), 'rock');
  const pale = new THREE.MeshStandardMaterial({ color: 0xc8d0e0, roughness: 0.4, metalness: 0.3 });
  // Floating rock chunks that tremble with resonance.
  const geo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 30; i++) {
    const m = new THREE.Mesh(model(`rock${i % 3}`) ?? geo, rock);
    const s = 0.8 + me.rand() * 2.8;
    m.scale.set(s, s * 0.8, s * 1.1);
    m.castShadow = true;
    const p = me.randomPoint(10, me.rand);
    const towers = me.sites.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r + 6) ? 20 : me.venueAt(p.x, p.z, 4) ? 16 : 0;
    const h = Math.max(4 + me.rand() * 14, s + 2.2, towers);
    me.group.add(m);
    const ph = me.rand() * 10;
    me.animated.push((t) => {
      const buzz = Math.sin(t * 0.6 + ph) > 0.7 ? 0.12 : 0.02;
      m.position.set(p.x + Math.sin(t * 47 + i) * buzz, p.y + h + Math.sin(t * 0.5 + ph) * 1.2, p.z + Math.cos(t * 53 + i) * buzz);
      m.rotation.y = t * 0.05 + i;
    });
  }
  // Tuning-fork monoliths emitting rings of sound.
  for (const p of scatter(me, 6, 20, me.walkRadius - 10, 14)) {
    me.obstacles.add(p.x, p.z, 2.4);
    const g = new THREE.Group();
    g.position.copy(p).setY(p.y - 0.3);
    g.rotation.y = me.rand() * Math.PI;
    const fork = model('tuning_fork');
    if (fork) g.add(new THREE.Mesh(fork, pale));
    else {
      const stem = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 1.2), pale);
      stem.position.y = 2;
      g.add(stem);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1, 1.2), pale);
      bridge.position.y = 4.5;
      g.add(bridge);
      for (const s of [-1, 1]) {
        const prong = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9, 1), pale);
        prong.position.set(1.75 * s, 9.5, 0);
        g.add(prong);
      }
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), glowMat(0xdfe8ff, 4));
    core.position.y = 9;
    g.add(core);
    g.traverse((o) => (o.castShadow = true));
    me.group.add(g);
    const wave = ripple(me, p, 17);
    const rings = [0, 1, 2].map(() => {
      const mat = glowMat(0xdfe8ff, 2.5, 0.8);
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      const r = new THREE.Mesh(wave.shape(), mat);
      r.position.copy(p);
      r.userData['drape'] = true;
      me.group.add(r);
      return r;
    });
    const ph = me.rand() * 3;
    me.animated.push((t) => {
      rings.forEach((r, i) => {
        const k = (t * 0.35 + ph + i / 3) % 1;
        wave.spread(r.geometry, 1 + k * 16);
        (r.material).opacity = (1 - k) * 0.7;
      });
      core.scale.setScalar(1 + Math.sin(t * 30) * 0.1);
    });
  }
  // Glowing fissures across the ground.
  const crackMs: THREE.Matrix4[] = [];
  for (let i = 0; i < 14; i++) {
    let p = me.randomPoint(12, me.rand);
    let a = me.rand() * Math.PI * 2;
    for (let k = 0; k < 9; k++) {
      a += (me.rand() - 0.5) * 1.2;
      const len = 1.5 + me.rand() * 2;
      const q = p.clone().add(new THREE.Vector3(Math.cos(a) * len, 0, Math.sin(a) * len));
      if (!me.contains(q.x, q.z, 4)) break;
      q.y = me.height(q.x, q.z);
      const mid = p.clone().lerp(q, 0.5);
      // Along the slope, and in pieces short enough to follow it.
      const bits = Math.ceil(len / 0.7);
      for (let b = 0; b < bits; b++) {
        const at = (f: number) => {
          const v = p.clone().lerp(q, f);
          return v.setY(me.height(v.x, v.z));
        };
        const [from, to] = [at(b / bits), at((b + 1) / bits)];
        mid.copy(from).lerp(to, 0.5);
        crackMs.push(new THREE.Matrix4().compose(mid.setY(mid.y + 0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, Math.atan2(to.y - from.y, len / bits), 'YXZ')), new THREE.Vector3((len / bits) * 1.12, 0.08, 0.25)));
      }
      p = q;
    }
  }
  const crackMat = glowMat(0xb0c8ff, 2.5);
  instanced(me, new THREE.BoxGeometry(1, 1, 1), crackMat, crackMs, false);
  me.animated.push((t) => crackMat.color.setRGB(0.69, 0.78, 1).multiplyScalar(1.8 + Math.sin(t * 1.3) * 0.8));
  crystals(me, 16, 0xbfd0ff, 18, 1.1);
}

function wild(me: Realm): void {
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3e8a3a, roughness: 0.85, flatShading: true });
  const bark = surfaced(new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.95 }), 'bark');
  trees(me, 95, leaf, bark, 15);
  // The great spirit tree on the far side of the vale.
  const R = me.radius;
  const at = me.local(R * 0.35, R * 0.4);
  at.y = me.height(at.x, at.z) - 1;
  const tree = new THREE.Group();
  tree.position.copy(at);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2e7a4a, emissive: 0x4dff7a, emissiveIntensity: 0.35, roughness: 0.7, flatShading: true });
  const trunk0 = model('spirit_trunk');
  const leaves = crown('spirit');
  const crown0 = leaves ?? model('spirit_crown');
  if (trunk0 && crown0) tree.add(new THREE.Mesh(trunk0, bark), new THREE.Mesh(crown0, leaves ? leafMaterial({ color: 0x3a9a5c, emissive: 0x4dff7a, emissiveIntensity: 0.22 }, 14, 28, 0.5) : crownMat));
  else {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4, 26, 10), bark);
    trunk.position.y = 13;
    tree.add(trunk);
    for (const [x, y, z, s] of [[0, 30, 0, 11], [7, 26, 3, 7], [-7, 27, -2, 7.5], [2, 33, -6, 6], [-3, 25, 7, 6]]) {
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), crownMat);
      c.position.set(x, y, z);
      tree.add(c);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.4, 9, 6), bark);
      root.position.set(Math.cos(a) * 4, 2, Math.sin(a) * 4);
      root.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      tree.add(root);
    }
  }
  tree.traverse((o) => (o.castShadow = true));
  me.group.add(tree);
  me.obstacles.add(at.x, at.z, 4.6);
  const glowLight = new THREE.PointLight(0x4dff7a, 150, 60, 2);
  glowLight.position.copy(at).setY(at.y + 22);
  me.addLight(glowLight);
  me.emitters.push({ pos: at.clone().setY(at.y + 24), kind: 'mote', rate: 10 });
  // Totems with glowing eyes.
  const wood = surfaced(new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8, flatShading: true }), 'planks');
  for (const p of scatter(me, 9, 16, me.walkRadius - 6)) {
    me.obstacles.add(p.x, p.z, 0.8);
    const g = new THREE.Group();
    g.position.copy(p).setY(p.y - 0.2);
    g.rotation.y = me.rand() * Math.PI * 2;
    const tiers = 2 + Math.floor(me.rand() * 3);
    for (let k = 0; k < tiers; k++) {
      const b = new THREE.Mesh(model('totem') ?? new THREE.BoxGeometry(1.1, 1.3, 1.1).translate(0, 0.65, 0), wood);
      b.position.y = k * 1.35;
      g.add(b);
      for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.05), glowMat(0x4dff7a, 4));
        eye.position.set(0.25 * s, 0.85 + k * 1.35, 0.56);
        g.add(eye);
      }
    }
    g.traverse((o) => (o.castShadow = true));
    me.group.add(g);
  }
  // Glowing mushroom clusters.
  const capGeo = model('mushroom_cap') ?? new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const capMs: THREE.Matrix4[] = [];
  const stemMs: THREE.Matrix4[] = [];
  for (const c of scatter(me, 16, 12, me.walkRadius - 4)) {
    for (let i = 0; i < 4; i++) {
      const p = c.clone().add(new THREE.Vector3((me.rand() - 0.5) * 3, 0, (me.rand() - 0.5) * 3));
      p.y = me.height(p.x, p.z);
      const s = 0.3 + me.rand() * 0.6;
      stemMs.push(mtx(me, p.clone(), new THREE.Vector3(s * 0.3, s * 1.6, s * 0.3)));
      capMs.push(mtx(me, p.clone().setY(p.y + s * 1.5), new THREE.Vector3(s, s * 0.6, s), 0));
    }
  }
  instanced(me, new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xd8e8d0 }), stemMs);
  instanced(me, capGeo, new THREE.MeshStandardMaterial({ color: 0x1a4a3a, emissive: 0x39ffb0, emissiveIntensity: 1.4 }), capMs, false);
  for (const p of scatter(me, 6, 20, me.walkRadius - 10)) me.emitters.push({ pos: p.setY(p.y + 1.5), kind: 'mote', rate: 3 });
}

/** How each realm is dressed. */
export const SCENERY: Partial<Record<Theme, (me: Realm) => void>> = {
  nexus, ember, mind, arcane, forge, umbra, citadel, mirage, circuit, shatter, wild,
};
