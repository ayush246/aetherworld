import * as THREE from 'three';
import { fit, model } from '../drawing/models';

/** Something to practise with, in the hand of a citizen's model. */
export function woodenSword(root: THREE.Object3D): THREE.Mesh | null {
  const hand = root.getObjectByName('handslotr');
  const geo = model('outlaw_blade');
  if (!hand || !geo) return null;
  const m = new THREE.Mesh(geo, WOOD);
  m.scale.set(1.25, 1.15, 2.4);
  m.castShadow = true;
  hand.add(m);
  return m;
}
const WOOD = new THREE.MeshStandardMaterial({ color: 0x9a7448, roughness: 0.85 });
WOOD.userData['shared'] = true;

export interface Weapon {
  group: THREE.Group;
  tip: THREE.Object3D;
  /** Second weapon for the left hand (twin daggers, twin pistols). */
  offhand?: THREE.Group;
  /** Muzzle of the offhand weapon. */
  offTip?: THREE.Object3D;
  update(dt: number, time: number, charge: number): void;
}

const metal = (color: THREE.ColorRepresentation, rough = 0.35, metalness = 0.85) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness });
const glow = (color: THREE.ColorRepresentation, k = 4) =>
  new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: k, roughness: 0.3 });

function shadow<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => ((c as THREE.Mesh).castShadow = true));
  return o;
}

/** Elemental: a staff with a storm orb orbited by elemental shards. */
export function tempestStaff(): Weapon {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.8 });
  const gold = metal(0xc9a14a, 0.3, 1);
  const kit = fit(g, 'tempest', { shaft: wood, gold });
  if (!kit) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.7, 8), wood);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.35;
    g.add(shaft);
  }
  const head = new THREE.Group();
  head.position.z = 1.22;
  g.add(head);
  for (let i = 0; !kit && i < 3; i++) {
    const prong = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 6, 16, Math.PI), gold);
    prong.rotation.set(Math.PI / 2, (i / 3) * Math.PI, 0, 'YXZ');
    head.add(prong);
  }
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 2), glow(0xffa040, 6));
  head.add(orb);
  const shards: THREE.Mesh[] = [];
  const cols = [0xff5522, 0x55ccff, 0xffee55];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), glow(cols[i], 5));
    head.add(s);
    shards.push(s);
  }
  shadow(g);
  return {
    group: g,
    tip: head,
    update(_dt, t, charge) {
      orb.scale.setScalar(1 + Math.sin(t * 8) * 0.1 + charge * 0.6);
      shards.forEach((s, i) => {
        const a = t * 3 + (i / 3) * Math.PI * 2;
        s.position.set(Math.cos(a) * 0.2, Math.sin(a * 1.3) * 0.05, Math.sin(a) * 0.2);
        s.rotation.y = t * 4;
      });
    },
  };
}

/** Psychic: hovering prisms and a halo ring around the hand. */
export function mindGauntlets(): Weapon {
  const g = new THREE.Group();
  const ringMat = glow(0xff4fd8, 4);
  const steel = metal(0x2a2440, 0.25, 0.9);
  let gauntlet = fit(g, 'mind', { gauntlet: steel, gem: ringMat })?.gauntlet;
  if (!gauntlet) {
    gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 10), steel);
    gauntlet.position.y = 0.05;
    g.add(gauntlet);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.008, 6, 40), ringMat);
  g.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.005, 6, 40), glow(0xb36bff, 3));
  g.add(ring2);
  const prisms: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), glow(i % 2 ? 0xff4fd8 : 0x9f7bff, 5));
    p.scale.y = 1.8;
    g.add(p);
    prisms.push(p);
  }
  const tip = new THREE.Object3D();
  tip.position.y = -0.08;
  g.add(tip);
  shadow(gauntlet);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      ring.rotation.x = t * 2;
      ring.rotation.y = t * 1.3;
      ring2.rotation.x = -t * 1.1;
      ring2.rotation.z = t * 1.7;
      const r = 0.25 + charge * 0.1;
      prisms.forEach((p, i) => {
        const a = t * 2.4 + (i / 4) * Math.PI * 2;
        p.position.set(Math.cos(a) * r, -0.05 + Math.sin(t * 3 + i) * 0.05, Math.sin(a) * r);
        p.rotation.y = t * 5;
      });
    },
  };
}

/** Arcane: a runeblade with a glowing fuller and floating runes. */
export function runeblade(): Weapon {
  const g = new THREE.Group();
  const fuller =
    fit(g, 'runeblade', {
      blade: metal(0xc8d4e6, 0.15, 1), guard: metal(0x6d5cff, 0.3, 0.9), glow: glow(0x6aa8ff, 6),
      grip: new THREE.MeshStandardMaterial({ color: 0x221a33, roughness: 0.7 }),
    })?.glow ?? plainRuneblade(g);
  const runes: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const rune = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 4, 6), glow(0x8fb8ff, 5));
    g.add(rune);
    runes.push(rune);
  }
  const tip = new THREE.Object3D();
  tip.position.z = 1.1;
  g.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      (fuller.material as THREE.MeshStandardMaterial).emissiveIntensity = 5 + Math.sin(t * 6) * 1.5 + charge * 6;
      runes.forEach((r, i) => {
        const z = 0.3 + ((t * 0.4 + i / 3) % 1) * 0.8;
        r.position.set(Math.sin(t * 3 + i * 2) * 0.09, Math.cos(t * 3 + i * 2) * 0.09, z);
        r.rotation.set(t * 2, t * 3, 0);
      });
    },
  };
}

/** Engineer: an arm-mounted plasma cannon with spinning coils. */
export function forgeCannon(): Weapon {
  const g = new THREE.Group();
  const steel = metal(0x5a5f66, 0.4, 0.9);
  const brass = metal(0xb07a3a, 0.35, 1);
  if (!fit(g, 'forge', { steel, brass })) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.32, 0.15), steel);
    body.position.y = 0.02;
    g.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.38, 12), steel);
    barrel.position.y = -0.3;
    g.add(barrel);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.06, 12), brass);
    muzzle.position.y = -0.5;
    g.add(muzzle);
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.04, 0.12), brass);
    vent.position.y = 0.16;
    g.add(vent);
  }
  const coils: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 6, 16), glow(0xffb13b, 4));
    c.rotation.x = Math.PI / 2;
    c.position.y = -0.18 - i * 0.1;
    g.add(c);
    coils.push(c);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), glow(0x39d0ff, 2.5));
  tank.position.set(0.1, 0.02, 0);
  g.add(tank);
  const tip = new THREE.Object3D();
  tip.position.y = -0.56;
  g.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      coils.forEach((c, i) => {
        const m = c.material as THREE.MeshStandardMaterial;
        m.emissiveIntensity = 2 + Math.max(0, Math.sin(t * 10 - i * 1.3)) * 4 + charge * 8;
      });
      (tank.material).emissiveIntensity = 2 + Math.sin(t * 3) * 0.8;
    },
  };
}

/** Bastion: a broad greatsword with a glowing gold rune channel. */
export function aegisGreatsword(): Weapon {
  const g = new THREE.Group();
  const channel =
    fit(g, 'aegis', {
      blade: metal(0xdfe4ee, 0.18, 1), gold: metal(0xd4a23a, 0.25, 1), glow: glow(0xffd86a, 5),
      grip: new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 0.8 }),
    })?.glow ?? plainGreatsword(g);
  const tip = new THREE.Object3D();
  tip.position.z = 1.5;
  g.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      (channel.material as THREE.MeshStandardMaterial).emissiveIntensity = 4 + Math.sin(t * 3) * 1 + charge * 8;
    },
  };
}

function dagger(color: number): { group: THREE.Group; edge: THREE.Mesh } {
  const g = new THREE.Group();
  const edge =
    fit(g, 'fang', {
      blade: metal(0xbfe8e0, 0.12, 1), edge: glow(color, 4), guard: metal(0x2a3a3a, 0.3, 0.9),
      grip: new THREE.MeshStandardMaterial({ color: 0x14201e, roughness: 0.7 }),
    })?.edge ?? plainDagger(g, color);
  shadow(g);
  return { group: g, edge };
}

/** Phantom: twin curved daggers with spectral edges. */
export function phantomFangs(): Weapon {
  const main = dagger(0x33ffd1);
  const off = dagger(0x9f7bff);
  const tip = new THREE.Object3D();
  tip.position.z = 0.5;
  main.group.add(tip);
  const offTip = new THREE.Object3D();
  offTip.position.z = 0.5;
  off.group.add(offTip);
  return {
    group: main.group,
    tip,
    offhand: off.group,
    offTip,
    update(_dt, t, charge) {
      const k = 3 + Math.sin(t * 7) * 1.5 + charge * 5;
      (main.edge.material as THREE.MeshStandardMaterial).emissiveIntensity = k;
      (off.edge.material as THREE.MeshStandardMaterial).emissiveIntensity = k;
      main.edge.visible = off.edge.visible = Math.sin(t * 23) > -0.85;
    },
  };
}

function pistol(color: number): { group: THREE.Group; coil: THREE.Mesh; tip: THREE.Object3D } {
  const g = new THREE.Group();
  const coil =
    fit(g, 'pistol', {
      body: metal(0x2a2e36, 0.35, 0.9), barrel: metal(0x7a808a, 0.25, 1), coil: glow(color, 4),
      grip: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.7 }),
    })?.coil ?? plainPistol(g, color);
  const tip = new THREE.Object3D();
  tip.position.set(0, -0.38, 0.04);
  g.add(tip);
  shadow(g);
  return { group: g, coil, tip };
}

/** Tempo: twin rapid-fire pistols with charge coils. */
export function tempoPistols(): Weapon {
  const a = pistol(0xd4ff3a);
  const b = pistol(0xd4ff3a);
  return {
    group: a.group,
    tip: a.tip,
    offhand: b.group,
    offTip: b.tip,
    update(_dt, t, charge) {
      const k = 2.5 + Math.max(0, Math.sin(t * 9)) * 3 + charge * 6;
      (a.coil.material as THREE.MeshStandardMaterial).emissiveIntensity = k;
      (b.coil.material as THREE.MeshStandardMaterial).emissiveIntensity = k;
    },
  };
}

/** Seismic: a heavy war hammer whose head hums with a vibrating core. */
export function quakeHammer(): Weapon {
  const g = new THREE.Group();
  if (!fit(g, 'quake', { shaft: metal(0x3a3a40, 0.5, 0.7), wrap: new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.9 }) })) plainHaft(g);
  const head = new THREE.Group();
  head.position.z = 1.18;
  g.add(head);
  const block = fit(head, 'quake', { block: metal(0x6a6e78, 0.45, 0.8), faces: metal(0x8a8e98, 0.3, 1) })?.block ?? plainHammerHead(head);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), glow(0xf0f4ff, 5));
  core.position.y = 0.11;
  head.add(core);
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.2 + i * 0.08, 0.008, 6, 32), glow(0xcfe0ff, 4));
    r.rotation.y = Math.PI / 2;
    head.add(r);
    rings.push(r);
  }
  const tip = new THREE.Object3D();
  head.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      const hum = Math.sin(t * 60) * 0.006 * (1 + charge * 4);
      block.position.set(hum, -hum, 0);
      core.scale.setScalar(1 + Math.sin(t * 12) * 0.15 + charge * 0.8);
      rings.forEach((r, i) => {
        r.scale.setScalar(1 + ((t * 1.5 + i * 0.5) % 1) * (0.6 + charge));
        (r.material as THREE.MeshStandardMaterial).emissiveIntensity = 4 * (1 - ((t * 1.5 + i * 0.5) % 1));
      });
    },
  };
}

/** Wildcaller: a long spirit rifle carved with living green runes. */
export function spiritRifle(): Weapon {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.75 });
  const steel = metal(0x3a3f44, 0.35, 0.9);
  if (!fit(g, 'rifle', { wood, steel })) plainRifle(g, wood, steel);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 12), glow(0x4dff7a, 4));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, -0.281, 0.115);
  g.add(lens);
  const runes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.025, 0.02), glow(0x4dff7a, 4));
    r.position.set(0, -0.36 - i * 0.07, 0.06);
    g.add(r);
    runes.push(r);
  }
  const tip = new THREE.Object3D();
  tip.position.set(0, -0.98, 0.05);
  g.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      runes.forEach((r, i) => {
        (r.material as THREE.MeshStandardMaterial).emissiveIntensity = 2 + Math.max(0, Math.sin(t * 4 - i)) * 4 + charge * 6;
      });
    },
  };
}

/** Void: a long scythe with a curved, light-drinking blade. */
export function eclipseScythe(): Weapon {
  const g = new THREE.Group();
  const edge =
    fit(g, 'scythe', { shaft: metal(0x15121c, 0.5, 0.6), blade: metal(0x0d0b12, 0.2, 1), edge: glow(0xa64dff, 5) })?.edge ?? plainScythe(g);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  core.position.z = 1.36;
  g.add(core);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 6, 32), glow(0xc77dff, 5));
  halo.position.z = 1.36;
  g.add(halo);
  const tip = new THREE.Object3D();
  tip.position.z = 1.36;
  g.add(tip);
  shadow(g);
  return {
    group: g,
    tip,
    update(_dt, t, charge) {
      halo.rotation.x = t * 2;
      halo.rotation.y = t * 1.4;
      halo.scale.setScalar(1 + charge * 0.6 + Math.sin(t * 5) * 0.08);
      (edge.material as THREE.MeshStandardMaterial).emissiveIntensity = 3 + Math.sin(t * 2.3) * 1.5 + charge * 5;
    },
  };
}

// ------------------------------------------------------------------ built-in shapes (without the part library)

function plainRuneblade(g: THREE.Group): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-0.045, 0);
  shape.lineTo(0.045, 0);
  shape.lineTo(0.04, 0.95);
  shape.lineTo(0, 1.12);
  shape.lineTo(-0.04, 0.95);
  shape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  bladeGeo.translate(0, 0, -0.006);
  bladeGeo.rotateX(Math.PI / 2); // shape's +Y becomes +Z (along the grip)
  const blade = new THREE.Mesh(bladeGeo, metal(0xc8d4e6, 0.15, 1));
  blade.position.z = 0.12;
  g.add(blade);
  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.82), glow(0x6aa8ff, 6));
  fuller.position.z = 0.6;
  g.add(fuller);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.04), metal(0x6d5cff, 0.3, 0.9));
  guard.position.z = 0.1;
  g.add(guard);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), glow(0x8fb8ff, 6));
  gem.position.z = 0.1;
  gem.position.y = 0.03;
  g.add(gem);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x221a33, roughness: 0.7 }));
  grip.rotation.x = Math.PI / 2;
  grip.position.z = -0.02;
  g.add(grip);
  return fuller;
}

function plainGreatsword(g: THREE.Group): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-0.085, 0);
  shape.lineTo(0.085, 0);
  shape.lineTo(0.075, 1.3);
  shape.lineTo(0, 1.52);
  shape.lineTo(-0.075, 1.3);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
  geo.translate(0, 0, -0.01);
  geo.rotateX(Math.PI / 2);
  const blade = new THREE.Mesh(geo, metal(0xdfe4ee, 0.18, 1));
  blade.position.z = 0.2;
  g.add(blade);
  const channel = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.034, 1.15), glow(0xffd86a, 5));
  channel.position.z = 0.85;
  g.add(channel);
  const gold = metal(0xd4a23a, 0.25, 1);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.08), gold);
  guard.position.z = 0.18;
  g.add(guard);
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 6), gold);
    wing.rotation.z = (s * Math.PI) / 2;
    wing.position.set(0.29 * s, 0, 0.18);
    g.add(wing);
  }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.36, 8), new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 0.8 }));
  grip.rotation.x = Math.PI / 2;
  g.add(grip);
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glow(0xffd86a, 4));
  pommel.position.z = -0.2;
  g.add(pommel);
  return channel;
}

function plainDagger(g: THREE.Group, color: number): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-0.035, 0);
  shape.quadraticCurveTo(0.05, 0.18, 0.012, 0.42);
  shape.lineTo(0, 0.46);
  shape.quadraticCurveTo(-0.02, 0.2, -0.035, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  geo.translate(0, 0, -0.004);
  geo.rotateX(Math.PI / 2);
  const blade = new THREE.Mesh(geo, metal(0xbfe8e0, 0.12, 1));
  blade.position.z = 0.07;
  g.add(blade);
  const edge = new THREE.Mesh(geo, glow(color, 4));
  edge.scale.set(1.15, 0.5, 1.02);
  edge.position.z = 0.07;
  g.add(edge);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.01, 6, 12), metal(0x2a3a3a, 0.3, 0.9));
  guard.position.z = 0.06;
  g.add(guard);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.13, 8), new THREE.MeshStandardMaterial({ color: 0x14201e, roughness: 0.7 }));
  grip.rotation.x = Math.PI / 2;
  grip.position.z = -0.01;
  g.add(grip);
  return edge;
}

function plainPistol(g: THREE.Group, color: number): THREE.Mesh {
  const body = metal(0x2a2e36, 0.35, 0.9);
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.07), body);
  slide.position.set(0, -0.12, 0.03);
  g.add(slide);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), metal(0x7a808a, 0.25, 1));
  barrel.position.set(0, -0.31, 0.04);
  g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, 0.13), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.7 }));
  grip.position.set(0, 0.01, -0.05);
  grip.rotation.x = -0.25;
  g.add(grip);
  const coil = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.18, 0.012), glow(color, 4));
  coil.position.set(0, -0.12, 0.068);
  g.add(coil);
  return coil;
}

function plainHaft(g: THREE.Group): void {
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.45, 8), metal(0x3a3a40, 0.5, 0.7));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.45;
  g.add(shaft);
  for (const z of [0, 0.12]) {
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.9 }));
    wrap.rotation.x = Math.PI / 2;
    wrap.position.z = z;
    g.add(wrap);
  }
}

function plainHammerHead(head: THREE.Group): THREE.Mesh {
  const stone = metal(0x6a6e78, 0.45, 0.8);
  const block = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.3), stone);
  head.add(block);
  for (const s of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 8), metal(0x8a8e98, 0.3, 1));
    face.rotation.z = Math.PI / 2;
    face.position.x = 0.33 * s;
    head.add(face);
  }
  return block;
}

function plainRifle(g: THREE.Group, wood: THREE.Material, steel: THREE.Material): void {
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.11), wood);
  stock.position.set(0, 0.2, -0.02);
  g.add(stock);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.09), steel);
  body.position.set(0, -0.15, 0.03);
  g.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.62, 10), steel);
  barrel.position.set(0, -0.66, 0.05);
  g.add(barrel);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.07), wood);
  fore.position.set(0, -0.48, 0.02);
  g.add(fore);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 10), steel);
  scope.position.set(0, -0.16, 0.115);
  g.add(scope);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, 0.12), wood);
  grip.position.set(0, 0.0, -0.06);
  grip.rotation.x = -0.3;
  g.add(grip);
}

function plainScythe(g: THREE.Group): THREE.Mesh {
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.9, 8), metal(0x15121c, 0.5, 0.6));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.45;
  g.add(shaft);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.35, 0.18, 0.75, -0.18);
  shape.quadraticCurveTo(0.38, 0.02, 0, -0.1);
  shape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.008, bevelSegments: 1 });
  const blade = new THREE.Mesh(bladeGeo, metal(0x0d0b12, 0.2, 1));
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0, 0, 1.32);
  g.add(blade);
  const edge = new THREE.Mesh(bladeGeo, glow(0xa64dff, 5));
  edge.scale.set(1.02, 1.15, 0.5);
  edge.rotation.x = Math.PI / 2;
  edge.position.set(0.002, -0.01, 1.32);
  g.add(edge);
  return edge;
}
