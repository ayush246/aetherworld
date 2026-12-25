import * as THREE from 'three';
import { fit, model } from '../drawing/models';

export interface RigColors {
  cloth: THREE.ColorRepresentation;
  cloth2: THREE.ColorRepresentation;
  skin: THREE.ColorRepresentation;
  accent: THREE.ColorRepresentation;
}

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Group;
  chest: THREE.Mesh;
  head: THREE.Group;
  skull: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  handR: THREE.Group;
  handL: THREE.Group;
  cape: THREE.Mesh;
  accent: THREE.MeshStandardMaterial;
  phase: number;
  /** Standing height of the pelvis (shorter legs lower it) and a forward hunch, set by race. */
  hip: number;
  lean: number;
}

function limb(len: number, r: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len - r * 2, 4, 10), mat);
  m.position.y = -len / 2;
  m.castShadow = true;
  return m;
}

/**
 * Builds a hooded fighter: parts from the model library hung on a hierarchy of joints that
 * animateRig poses (plain primitives without the library). Feet at y=0, height ~1.8.
 */
export function buildRig(colors: RigColors): Rig {
  const cloth = new THREE.MeshStandardMaterial({ color: colors.cloth, roughness: 0.85 });
  const cloth2 = new THREE.MeshStandardMaterial({ color: colors.cloth2, roughness: 0.7, metalness: 0.2 });
  const skin = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.6 });
  const accent = new THREE.MeshStandardMaterial({
    color: 0x111111,
    emissive: new THREE.Color(colors.accent),
    emissiveIntensity: 3,
    roughness: 0.4,
  });

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.98;
  root.add(body);

  // All or nothing, so a body never mixes modelled and plain parts.
  const kit = !!model('body_chest');

  // Pelvis + torso
  if (!kit) {
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.12, 4, 10), cloth2);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.castShadow = true;
    body.add(pelvis);
  } else fit(body, 'body', { hips: cloth2 });
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  body.add(torso);
  let chest: THREE.Mesh;
  if (kit) {
    chest = fit(torso, 'body', { chest: cloth })!.chest;
    // Children of the chest, so armour widens with it on broad races.
    fit(chest, 'body', { armor: cloth2, trim: accent }, false);
  } else {
    chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 4, 12), cloth);
    chest.position.y = 0.28;
    chest.scale.set(1.15, 1, 0.8);
    chest.castShadow = true;
    torso.add(chest);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 20), accent);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.06;
    belt.scale.set(1.1, 0.8, 1);
    torso.add(belt);
    const pauldronGeo = new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(pauldronGeo, cloth2);
      p.position.set(0.25 * s, 0.5, 0);
      p.scale.set(1.2, 0.8, 1.1);
      p.castShadow = true;
      torso.add(p);
    }
    // Glowing sigil on chest
    const sigil = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), accent);
    sigil.position.set(0, 0.36, 0.17);
    torso.add(sigil);
  }

  // Head with hood and glowing visor
  const head = new THREE.Group();
  head.position.y = 0.62;
  torso.add(head);
  let skull: THREE.Mesh;
  if (kit) {
    skull = fit(head, 'body', { skull: skin }, false)!.skull;
    skull.position.y = 0.12;
    fit(head, 'body', { hood: cloth });
    fit(head, 'body', { visor: accent }, false);
  } else {
    skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin);
    skull.position.y = 0.12;
    skull.castShadow = true;
    head.add(skull);
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      cloth,
    );
    hood.position.set(0, 0.14, -0.02);
    hood.rotation.x = -0.35;
    hood.castShadow = true;
    head.add(hood);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.03, 0.04), accent);
    visor.position.set(0, 0.14, 0.115);
    head.add(visor);
  }

  // Arms
  const mkArm = (s: number): [THREE.Group, THREE.Group, THREE.Group] => {
    const arm = new THREE.Group();
    arm.position.set(0.27 * s, 0.48, 0);
    torso.add(arm);
    if (kit) fit(arm, 'body', { arm: cloth });
    else arm.add(limb(0.3, 0.06, cloth));
    const fore = new THREE.Group();
    fore.position.y = -0.29;
    arm.add(fore);
    if (kit) {
      fit(fore, 'body', { forearm: cloth2 });
      fit(fore, 'body', { band: accent }, false);
    } else {
      fore.add(limb(0.28, 0.05, cloth2));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 14), accent);
      band.rotation.x = Math.PI / 2;
      band.position.y = -0.2;
      fore.add(band);
    }
    const hand = new THREE.Group();
    hand.position.y = -0.3;
    fore.add(hand);
    if (kit) fit(hand, 'body', { hand: skin }, false);
    else {
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skin);
      fist.castShadow = true;
      hand.add(fist);
    }
    return [arm, fore, hand];
  };
  const [armL, foreL, handL] = mkArm(-1);
  const [armR, foreR, handR] = mkArm(1);

  // Legs
  const mkLeg = (s: number): [THREE.Group, THREE.Group] => {
    const leg = new THREE.Group();
    leg.position.set(0.11 * s, -0.04, 0);
    body.add(leg);
    if (kit) fit(leg, 'body', { thigh: cloth2 });
    else leg.add(limb(0.46, 0.075, cloth2));
    const shin = new THREE.Group();
    shin.position.y = -0.45;
    leg.add(shin);
    if (kit) fit(shin, 'body', { shin: cloth, boot: cloth2 });
    else {
      shin.add(limb(0.46, 0.065, cloth));
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), cloth2);
      boot.position.set(0, -0.47, 0.04);
      boot.castShadow = true;
      shin.add(boot);
    }
    return [leg, shin];
  };
  const [legL, shinL] = mkLeg(-1);
  const [legR, shinR] = mkLeg(1);

  // Cape: a bent plane hanging from the shoulders.
  const capeGeo = new THREE.PlaneGeometry(0.5, 0.95, 4, 8);
  capeGeo.translate(0, -0.475, 0);
  const cape = new THREE.Mesh(
    capeGeo,
    new THREE.MeshStandardMaterial({ color: colors.cloth, roughness: 0.9, side: THREE.DoubleSide }),
  );
  cape.position.set(0, 0.52, -0.16);
  cape.castShadow = true;
  torso.add(cape);
  cape.userData['base'] = (capeGeo.attributes['position'] as THREE.BufferAttribute).array.slice();

  return { root, body, torso, chest, head, skull, armL, armR, foreL, foreR, legL, legR, shinL, shinR, handR, handL, cape, accent, phase: 0, hip: 0.98, lean: 0 };
}

export interface AnimInput {
  /** Horizontal speed in m/s. */
  speed: number;
  airborne: boolean;
  /** 0..1 how much the casting pose blends in. */
  cast: number;
  /** Idle hover for mentors. */
  hover?: boolean;
  dt: number;
  time: number;
  /** Weapon style decides the casting pose. */
  pose?: 'staff' | 'fist' | 'blade' | 'cannon' | 'scythe' | 'greatsword' | 'daggers' | 'pistols' | 'hammer' | 'rifle';
  /** Set false to skip the (costly) cape cloth update for distant rigs. */
  cape?: boolean;
  /** Seated meditation pose. */
  sit?: boolean;
  /** Astride a horse. */
  ride?: boolean;
}

const lerp = THREE.MathUtils.lerp;

/** Metres from hip to sole. */
const LEG = 0.94;
/** The knee folds as the leg comes forward (`on` > 0), and gives a little as the foot lands. */
const knee = (on: number, ahead: number) => 0.12 + Math.max(0, on) ** 1.3 * 1.55 + Math.max(0, ahead) * 0.18;

export function animateRig(r: Rig, a: AnimInput): void {
  const stride = Math.min(1, a.speed / 7);
  // How far the legs swing, and so how long a step is: the feet keep to the ground instead of sliding.
  const swing = a.airborne ? 0.15 : Math.min(1, a.speed) * Math.min(0.85, 0.28 + a.speed * 0.07);
  const flight = 1 + 0.4 * THREE.MathUtils.smoothstep(a.speed, 3, 7);
  r.phase += a.dt * (a.speed < 0.05 || a.airborne ? 4 : Math.min(15, (Math.PI * a.speed) / (2 * LEG * Math.sin(swing) * flight)));
  const s = Math.sin(r.phase);
  const c = Math.cos(r.phase);
  const k = 1 - Math.exp(-a.dt * 14);

  const idle = Math.sin(a.time * 2) * 0.03;
  const legL = a.airborne ? -0.6 : s * swing;
  const legR = a.airborne ? 0.3 : -s * swing;
  const quick = 1 - Math.exp(-a.dt * 30);
  r.legL.rotation.x = lerp(r.legL.rotation.x, legL, quick);
  r.legR.rotation.x = lerp(r.legR.rotation.x, legR, quick);
  r.shinL.rotation.x = lerp(r.shinL.rotation.x, a.airborne ? 1.1 : knee(-c, -s) * swing, quick);
  r.shinR.rotation.x = lerp(r.shinR.rotation.x, a.airborne ? 0.5 : knee(c, s) * swing, quick);

  r.body.position.y = r.hip + (a.airborne ? 0 : Math.abs(c) * 0.06 * stride) + (a.hover ? Math.sin(a.time * 1.5) * 0.08 : 0);
  r.torso.rotation.x = lerp(r.torso.rotation.x, 0.08 + r.lean + stride * 0.15, k);
  // Shoulders turn against the hips and the weight rolls from foot to foot; the head stays level.
  const roll = a.airborne ? 0 : swing;
  r.torso.rotation.y = lerp(r.torso.rotation.y, s * 0.24 * roll, k);
  r.torso.rotation.z = lerp(r.torso.rotation.z, c * 0.07 * roll, k);
  r.head.rotation.y = lerp(r.head.rotation.y, -s * 0.2 * roll, k);
  r.head.rotation.z = lerp(r.head.rotation.z, -c * 0.06 * roll, k);

  // Arm swing vs casting pose.
  const armSwingL = -s * 0.85 * roll + idle;
  const armSwingR = s * 0.85 * roll - idle;
  let castR = -1.45;
  let castRz = 0.1;
  let foreR = -0.2;
  let castL = 0;
  let foreL = -0.35;
  let castLz = -0.08;
  // How strongly the left arm follows its casting pose (two-handed and dual-wield styles).
  let leftK = 0.3;
  switch (a.pose) {
    case 'staff':
      castR = -1.1; foreR = -0.6; castRz = 0.2;
      break;
    case 'blade':
    case 'scythe':
      castR = -0.9; foreR = -0.9; castRz = 0.5;
      break;
    case 'greatsword':
      castR = -1.0; foreR = -1.0; castRz = 0.35; castL = -0.9; foreL = -1.0; castLz = 0.45; leftK = 1;
      break;
    case 'hammer':
      castR = -1.35; foreR = -1.05; castRz = 0.3; castL = -1.25; foreL = -1.0; castLz = 0.5; leftK = 1;
      break;
    case 'daggers':
      castR = -0.95; foreR = -0.8; castRz = 0.35; castL = -0.95; foreL = -0.8; castLz = -0.35; leftK = 1;
      break;
    case 'fist':
      castR = -1.5; foreR = -0.05; castL = -1.3; leftK = 1;
      break;
    case 'pistols':
      castR = -1.55; foreR = 0; castRz = 0.12; castL = -1.55; foreL = 0; castLz = -0.12; leftK = 1;
      break;
    case 'rifle':
      castR = -1.45; foreR = -0.15; castRz = 0.05; castL = -1.2; foreL = -0.7; castLz = 0.55; leftK = 1;
      break;
    case 'cannon':
      castR = -1.55; foreR = 0; castRz = 0.05;
      break;
  }
  const lk = a.cast * leftK;
  r.armR.rotation.x = lerp(r.armR.rotation.x, lerp(armSwingR, castR, a.cast), k);
  r.armR.rotation.z = lerp(r.armR.rotation.z, lerp(0.08, castRz, a.cast), k);
  r.foreR.rotation.x = lerp(r.foreR.rotation.x, lerp(-0.3 - stride * 0.95 + s * 0.35 * roll, foreR, a.cast), k);
  r.armL.rotation.x = lerp(r.armL.rotation.x, lerp(armSwingL, castL, lk), k);
  r.armL.rotation.z = lerp(r.armL.rotation.z, lerp(-0.08, castLz, lk), k);
  r.foreL.rotation.x = lerp(r.foreL.rotation.x, lerp(-0.35 - stride * 0.95 - s * 0.35 * roll, foreL, lk), k);
  r.head.rotation.x = lerp(r.head.rotation.x, -0.08 - stride * 0.1, k);
  if (a.ride) {
    r.legL.rotation.x = r.legR.rotation.x = -0.85;
    r.legL.rotation.z = 0.42;
    r.legR.rotation.z = -0.42;
    r.shinL.rotation.x = r.shinR.rotation.x = 1.05;
    r.armL.rotation.x = r.armR.rotation.x = -0.75;
    r.foreL.rotation.x = r.foreR.rotation.x = -0.65;
    r.torso.rotation.x = lerp(r.torso.rotation.x, 0.22, k);
  } else if (a.sit) {
    // Cross-legged float.
    r.body.position.y = r.hip - 0.43 + Math.sin(a.time * 1.5) * 0.06;
    r.legL.rotation.x = lerp(r.legL.rotation.x, -1.5, k);
    r.legR.rotation.x = lerp(r.legR.rotation.x, -1.5, k);
    r.legL.rotation.z = lerp(r.legL.rotation.z, -0.6, k);
    r.legR.rotation.z = lerp(r.legR.rotation.z, 0.6, k);
    r.shinL.rotation.x = lerp(r.shinL.rotation.x, 2.4, k);
    r.shinR.rotation.x = lerp(r.shinR.rotation.x, 2.4, k);
    r.armL.rotation.x = lerp(r.armL.rotation.x, -0.5, k);
    r.armR.rotation.x = lerp(r.armR.rotation.x, -0.5, k);
    r.foreL.rotation.x = lerp(r.foreL.rotation.x, -0.9, k);
    r.foreR.rotation.x = lerp(r.foreR.rotation.x, -0.9, k);
    r.torso.rotation.x = lerp(r.torso.rotation.x, 0, k);
  } else {
    r.legL.rotation.z = lerp(r.legL.rotation.z, 0, k);
    r.legR.rotation.z = lerp(r.legR.rotation.z, 0, k);
  }
  if (a.cape === false) return;

  // Cape flutter.
  const pos = r.cape.geometry.attributes['position'] as THREE.BufferAttribute;
  const base = r.cape.userData['base'] as Float32Array;
  // Cloth is slow to follow: it fills as they set off and falls after they stop.
  const flow = lerp((r.cape.userData['flow'] as number | undefined) ?? 0.15, 0.15 + stride * 0.6 + (a.airborne ? 0.4 : 0), 1 - Math.exp(-a.dt * 3.5));
  r.cape.userData['flow'] = flow;
  for (let i = 0; i < pos.count; i++) {
    const by = base[i * 3 + 1];
    const t = -by / 0.95;
    const bx = base[i * 3];
    pos.setZ(i, -t * t * flow * 0.6 + (Math.sin(a.time * 4.5 - t * 5 + bx * 3) * 0.05 + Math.sin(r.phase * 2 - t * 3) * 0.035 * roll) * t * (0.3 + flow * 1.3));
    pos.setY(i, by + t * t * flow * 0.15);
  }
  pos.needsUpdate = true;
  r.cape.geometry.computeVertexNormals();
}
