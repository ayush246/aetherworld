/**
 * The outer-ring disciplines: Bastion (greatsword + armour), Phantom (twin daggers +
 * illusions), Tempo (twin pistols + speed), Seismic (war hammer + vibration) and
 * Wildcaller (spirit rifle + summoning).
 */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Actor } from '../actor';
import type { Person } from '../people/people';
import { glowMat } from '../drawing/effects';
import { aegisGreatsword, phantomFangs, quakeHammer, spiritRifle, tempoPistols } from '../people/weapons';
import { bearBody, wolfBody, type MinionOpts } from './minions';
import { afterimage, aimAt, arc, bolt, cone, explode, facing, ground, later, type Discipline } from './power-kit';

const hpK = (c: Person) => c.hp / c.maxHp;
const ultWant = (_c: Person, t: Actor, _d: number, crowd: number, near: number) => crowd >= 3 || near >= 3 || t.maxHp >= 250;
const nearCam = (ctx: Ctx, p: THREE.Vector3, d = 70) => p.distanceTo(ctx.camera.position) < d;

/** Add a timed armour bonus (stacks additively; damage reduction is capped in hurt). */
function armorBuff(c: Person, amount: number, seconds: number, onTick?: (time: number, dt: number) => void): void {
  c.armor += amount;
  let time = 0;
  c.addTask((dt) => {
    time += dt;
    onTick?.(time, dt);
    if (time < seconds && c.alive) return true;
    c.armor = Math.max(0, c.armor - amount);
    return false;
  });
}

/** Golden armour plates and a shimmering shell around a person, removed by the returned function. */
function armourShell(c: Person, color: number, scale = 1): { group: THREE.Group; remove(): void } {
  const g = new THREE.Group();
  const plate = new THREE.MeshStandardMaterial({ color: 0xd4a23a, metalness: 1, roughness: 0.25, emissive: color, emissiveIntensity: 0.35 });
  for (const s of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), plate);
    pauldron.position.set(0.3 * s, 1.47, 0);
    pauldron.scale.set(1.1, 0.8, 1);
    g.add(pauldron);
  }
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.08), plate);
  chest.position.set(0, 1.25, 0.15);
  g.add(chest);
  const shell = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1, 4, 16), glowMat(color, 1.2, 0.18));
  shell.position.y = 1;
  g.add(shell);
  g.scale.setScalar(scale);
  c.group.add(g);
  return {
    group: g,
    remove() {
      c.group.remove(g);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      plate.dispose();
    },
  };
}


function besideCaster(c: Person, side: number, dist: number): THREE.Vector3 {
  const f = facing(c);
  const p = c.pos.clone().add(new THREE.Vector3(f.z * side * dist, 0, -f.x * side * dist));
  if (!c.realm.contains(p.x, p.z, 2)) p.copy(c.pos);
  return ground(c, p);
}

// ===================================================================== Bastion

const GOLD = 0xffd86a;

const bastion: Discipline = {
  id: 'bastion',
  name: 'Bastion',
  school: 'Steel & Armour',
  weaponName: 'Aegis Greatsword',
  color: GOLD,
  css: '#ffdf80',
  pose: 'greatsword',
  prefRange: 3.2,
  buildWeapon: aegisGreatsword,
  abilities: [
    {
      key: 'LMB', name: 'Cleave', cost: 5, cooldown: 1.1, range: 5.5,
      cast(ctx, c) {
        c.swing = 1;
        cone(ctx, c, 5.5, Math.PI * 0.5, 32, '#ffe9a8', 6);
        arc(ctx, c, 2.6, 5.4, GOLD, 0.3);
        ctx.sfx.play('slash', c.center);
        return true;
      },
    },
    {
      key: 'Q', name: 'Shield Charge', cost: 18, cooldown: 7, range: 18,
      want: (_c, _t, d) => d > 5 && d < 18,
      cast(ctx, c, t) {
        if (!t) return false;
        const dir = t.pos.clone().sub(c.pos).setY(0);
        const dist = Math.min(18, dir.length() + 3);
        dir.normalize();
        const end = c.pos.clone().addScaledVector(dir, dist);
        if (!c.realm.contains(end.x, end.z, 2)) return false;
        const dur = 0.4;
        c.dash = dir.clone().multiplyScalar(dist / dur);
        const shield = new THREE.Mesh(new THREE.CircleGeometry(1.1, 6), glowMat(GOLD, 2.2, 0.7));
        shield.position.set(0, 1.1, 0.9);
        c.group.add(shield);
        ctx.sfx.play('deploy', c.center, 0.7);
        const hit = new Set<Actor>();
        let time = 0;
        armorBuff(c, 0.5, dur + 0.2, (tt) => {
          time = tt;
          ctx.smoke.emit({ pos: c.pos, count: 1, spread: 0.5, speed: 1, color: 0x6a6450, size: 0.8, sizeEnd: 1.8, life: 0.7, drag: 2 });
          for (const a of ctx.sim.hostilesNear(c, c.center.clone().addScaledVector(dir, 0.8), 2.4)) {
            if (hit.has(a)) continue;
            hit.add(a);
            // A sparring partner is staggered, not locked down.
            a.stun = Math.max(a.stun, a.duelWith === c ? 0.7 : 1);
            ctx.sim.hurt(a, 28, c, { color: '#ffe9a8', knock: dir.clone().multiplyScalar(12).setY(4) });
            ctx.fx.sphere(a.center, GOLD, 1.6, 0.25, 2.5);
            ctx.sfx.play('hit', a.center, 0.6);
          }
          if ((time >= dur || !c.alive) && shield.parent) {
            c.dash = null;
            c.group.remove(shield);
            shield.geometry.dispose();
            (shield.material as THREE.Material).dispose();
          }
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Bulwark', cost: 22, cooldown: 14, range: 30,
      want: (c, _t, _d, _crowd, near) => near >= 2 || hpK(c) < 0.6,
      cast(ctx, c) {
        if (c.armor >= 0.5) return false;
        const shell = armourShell(c, GOLD);
        ctx.sfx.play('arcane', c.center);
        ctx.fx.ring(c.pos, GOLD, 6, 0.6, 2.5);
        // Draw the Hollow's wrath onto the Bastion.
        for (const h of ctx.sim.hollow) {
          if (h.alive && h.realm === c.realm && h.pos.distanceTo(c.pos) < 16) h.target = c;
        }
        let pulse = 0;
        armorBuff(c, 0.5, 7, (time, dt) => {
          pulse -= dt;
          if (pulse <= 0) {
            pulse = 1;
            ctx.fx.ring(c.pos.clone(), GOLD, 3.5, 0.6, 1.5);
          }
          (shell.group.children[3] as THREE.Mesh).rotation.y = time;
          if (time >= 6.95 || !c.alive) shell.remove();
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Titan Form', cost: 60, cooldown: 28, range: 8,
      want: ultWant,
      cast(ctx, c) {
        const base = c.baseScale;
        const shell = armourShell(c, GOLD, 1);
        ctx.sfx.play('summon', c.center);
        ctx.sfx.play('bigboom', c.center, 0.4);
        ctx.fx.beam(c.pos.clone().setY(c.pos.y + 60), c.pos, GOLD, 0.6, 0.8, 3);
        let slam = 0.8;
        const DUR = 9;
        armorBuff(c, 0.5, DUR, (time, dt) => {
          const grow = Math.min(1, time * 3) * (time > DUR - 0.4 ? (DUR - time) / 0.4 : 1);
          c.group.scale.setScalar(base * (1 + 0.6 * Math.max(0, grow)));
          slam -= dt;
          if (slam <= 0 && c.alive) {
            slam = 0.9;
            c.swing = 1;
            const at = ground(c, c.pos.clone().addScaledVector(facing(c), 2.8));
            explode(ctx, c, at.setY(at.y + 0.5), { radius: 6, damage: 34, color: GOLD, color2: 0x442a00, force: 9, stun: 0.4, sound: 'explosion', dmgColor: '#ffe9a8' });
            if (nearCam(ctx, at, 60)) ctx.shake = Math.max(ctx.shake, 0.2);
          }
          if (Math.random() < dt * 20) ctx.glow.emit({ pos: c.center, count: 1, spread: 1, speed: 1, vel: new THREE.Vector3(0, 2, 0), color: GOLD, size: 0.4, life: 0.8, intensity: 3 });
          if (time >= DUR - 0.05 || !c.alive) {
            c.group.scale.setScalar(base);
            shell.remove();
          }
        });
        return true;
      },
    },
  ],
};

// ===================================================================== Phantom

const TEAL = 0x33ffd1;
const VIOLET = 0x9f7bff;

function illusion(ctx: Ctx, c: Person, at: THREE.Vector3, life: number): void {
  const g = c.ghost(TEAL, 0.55);
  const body = g.obj;
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  const opts: MinionOpts = {
    owner: c, kind: 'illusion', name: `Illusion of ${c.name}`, body,
    hp: 45, life, speed: 6.5, damage: 9, reach: 2.2, attackEvery: 0.7, radius: 0.45, height: 1.8, color: TEAL, taunt: 0.3,
    fade: (k) => (g.material.opacity = 0.55 * k),
    animate: (t, _s, attack) => {
      body.position.y = Math.sin(t * 3) * 0.05;
      body.rotation.x = attack * 0.35;
    },
  };
  ctx.sim.summonMinion(ctx, opts, at);
}

const phantom: Discipline = {
  id: 'phantom',
  name: 'Phantom',
  school: 'Mirrors & Masks',
  weaponName: 'Phantom Fangs',
  color: TEAL,
  css: '#5dffd9',
  pose: 'daggers',
  prefRange: 2.6,
  buildWeapon: phantomFangs,
  abilities: [
    {
      key: 'LMB', name: 'Twin Fang', cost: 3, cooldown: 0.55, range: 3.6,
      cast(ctx, c) {
        c.swing = 1;
        cone(ctx, c, 3.6, Math.PI * 0.45, 17, '#9dfff0', 2);
        arc(ctx, c, 1.2, 3, TEAL, 0.18);
        ctx.sfx.play('slash', c.center, 0.6);
        later(ctx, () => {
          if (!c.alive) return;
          cone(ctx, c, 3.6, Math.PI * 0.45, 17, '#c9b8ff', 2);
          arc(ctx, c, 1.2, 3, VIOLET, 0.18);
          ctx.sfx.play('slash', c.center, 0.5);
        }, 130);
        return true;
      },
    },
    {
      key: 'Q', name: 'Fan of Knives', cost: 14, cooldown: 5, range: 18,
      want: (_c, _t, d, crowd) => d > 4 || crowd >= 2,
      cast(ctx, c, t, at) {
        const from = c.center.clone().setY(c.pos.y + 1.3);
        const aim = aimAt(t, at).sub(from).setY(0).normalize();
        const base = Math.atan2(aim.x, aim.z);
        ctx.sfx.play('slash', from);
        for (let i = 0; i < 7; i++) {
          const a = base + (i - 3) * 0.14;
          const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
          const g = new THREE.Group();
          const blade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.6, 4), glowMat(i % 2 ? VIOLET : TEAL, 3, 0.9));
          blade.rotation.x = Math.PI / 2;
          g.add(blade);
          ctx.projectiles.spawn({
            pos: from.clone(), vel: dir.multiplyScalar(38), radius: 0.3, life: 0.6, gravity: 0, owner: c, pierce: 1, mesh: g,
            trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 1, speed: 0.2, color: TEAL, size: 0.25, life: 0.25, intensity: 3 }),
            onHit: (_pp, h) => ctx.sim.hurt(h, 16, c, { color: '#9dfff0' }),
          });
        }
        return true;
      },
    },
    {
      key: 'E', name: 'Mirror Images', cost: 24, cooldown: 13, range: 25,
      // Illusions only fool the Hollow; pointless in a spar.
      allow: (c) => c.summons === 0 && !c.duelWith,
      cast(ctx, c) {
        c.invuln = Math.max(c.invuln, 0.6);
        for (const side of [-1, 1]) {
          const p = besideCaster(c, side, 2.5);
          illusion(ctx, c, p, 9);
          for (let i = 0; i < 6; i++) ctx.glow.emit({ pos: c.center.clone().lerp(p.clone().setY(p.y + 1), i / 6), count: 2, speed: 0.4, color: TEAL, size: 0.3, life: 0.4, intensity: 3 });
        }
        ctx.sfx.play('blink', c.center);
        return true;
      },
    },
    {
      key: 'R', name: 'Phantom Masquerade', cost: 55, cooldown: 24, range: 12,
      want: ultWant,
      cast(ctx, c, t) {
        if (!t) return false;
        const center = t.pos.clone();
        c.invuln = Math.max(c.invuln, 1.6);
        ctx.sfx.play('summon', center);
        ctx.fx.ring(center, TEAL, 8, 0.8, 2.5);
        const N = 6;
        for (let i = 0; i < N; i++) {
          later(ctx, () => {
            if (!c.alive) return;
            const a = (i / N) * Math.PI * 2 + Math.random() * 0.3;
            const start = ground(c, center.clone().add(new THREE.Vector3(Math.cos(a) * 7, 0, Math.sin(a) * 7)));
            const end = ground(c, center.clone().add(new THREE.Vector3(-Math.cos(a) * 7, 0, -Math.sin(a) * 7)));
            const g = c.ghost(i % 2 ? VIOLET : TEAL, 0.7);
            g.obj.position.copy(start);
            g.obj.rotation.y = Math.atan2(end.x - start.x, end.z - start.z);
            const hit = new Set<Actor>();
            ctx.sfx.play('slash', start, 0.6);
            ctx.fx.add(g.obj, 0.5, (k) => {
              const m = Math.min(1, k / 0.55);
              g.obj.position.lerpVectors(start, end, m);
              g.obj.position.y = Math.max(start.y, end.y) + Math.sin(m * Math.PI) * 0.6;
              g.material.opacity = 0.7 * (1 - Math.max(0, k - 0.6) / 0.4);
              for (const h of ctx.sim.hostilesNear(c, g.obj.position.clone().setY(g.obj.position.y + 1), 2.4)) {
                if (hit.has(h)) continue;
                hit.add(h);
                ctx.sim.hurt(h, 34, c, { color: '#9dfff0' });
                ctx.glow.emit({ pos: h.center, count: 16, speed: 5, color: TEAL, color2: VIOLET, size: 0.35, life: 0.4, intensity: 3 });
              }
            });
          }, i * 120);
        }
        later(ctx, () => explode(ctx, c, center.clone().setY(center.y + 1), { radius: 6, damage: 30, color: TEAL, color2: VIOLET, force: 6, sound: 'blink', smoke: false, dmgColor: '#9dfff0' }), N * 120 + 450);
        return true;
      },
    },
  ],
};

// ======================================================================= Tempo

const LIME = 0xd4ff3a;

function tempoShot(ctx: Ctx, c: Person, from: THREE.Vector3, target: Actor | null, at: THREE.Vector3, dmg: number, homing = 0): void {
  const dir = aimAt(target, at).sub(from).normalize();
  dir.x += (Math.random() - 0.5) * 0.02;
  dir.y += (Math.random() - 0.5) * 0.02;
  ctx.projectiles.spawn({
    pos: from, vel: dir.normalize().multiplyScalar(110), radius: 0.15, life: 0.6, gravity: 0, owner: c, pierce: 0,
    homing, target,
    mesh: bolt(LIME, 0.07, 7),
    onHit: (_pp, a) => ctx.sim.hurt(a, dmg, c, { color: '#efffa0' }),
    onImpact: (_pp, pt) => ctx.glow.emit({ pos: pt, count: 6, speed: 4, color: LIME, size: 0.2, life: 0.25, intensity: 3, gravity: 8 }),
  });
  ctx.glow.emit({ pos: from, count: 3, speed: 2, color: 0xf0ffb0, size: 0.25, life: 0.1, intensity: 3 });
}

const tempo: Discipline = {
  id: 'tempo',
  name: 'Tempo',
  school: 'Speed & Momentum',
  weaponName: 'Twin Chronos Pistols',
  color: LIME,
  css: '#dcff5a',
  pose: 'pistols',
  prefRange: 12,
  buildWeapon: tempoPistols,
  abilities: [
    {
      key: 'LMB', name: 'Twin Shot', cost: 4, cooldown: 0.5, range: 30,
      cast(ctx, c, t, at) {
        tempoShot(ctx, c, c.muzzle(), t, at, 12);
        ctx.sfx.play('laser', c.center, 0.4);
        c.recoil = 1;
        later(ctx, () => {
          if (!c.alive) return;
          tempoShot(ctx, c, c.offMuzzle(), t?.alive ? t : null, at, 12);
          c.recoil = 1;
        }, 90);
        return true;
      },
    },
    {
      key: 'Q', name: 'Blitz', cost: 16, cooldown: 6, range: 22,
      want: (_c, _t, d, crowd) => d > 6 || crowd >= 2,
      cast(ctx, c, t) {
        if (!t) return false;
        const targets = ctx.sim.hostilesNear(c, c.center, 18).sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos)).slice(0, 3);
        if (!targets.includes(t)) targets.unshift(t);
        const legs = targets.slice(0, 3);
        const LEG = 0.14;
        c.invuln = Math.max(c.invuln, legs.length * LEG + 0.15);
        ctx.sfx.play('blink', c.center, 0.7);
        let leg = -1;
        let legT = LEG;
        let ghostT = 0;
        c.addTask((dt) => {
          legT += dt;
          ghostT -= dt;
          if (ghostT <= 0 && nearCam(ctx, c.pos)) {
            ghostT = 0.035;
            afterimage(ctx, c, LIME, 0.35, 0.4);
          }
          if (legT >= LEG) {
            if (leg >= 0) {
              const hitT = legs[leg];
              if (hitT.alive) {
                hitT.slow = Math.max(hitT.slow, 1.5);
                ctx.sim.hurt(hitT, 24, c, { color: '#efffa0' });
                ctx.fx.ring(hitT.pos, LIME, 2.5, 0.3, 2.5);
              }
            }
            leg++;
            legT = 0;
            if (leg >= legs.length || !c.alive) {
              c.dash = null;
              return false;
            }
            const tgt = legs[leg];
            const dir = tgt.pos.clone().sub(c.pos).setY(0);
            const len = dir.length() + 3;
            dir.normalize();
            c.yaw = Math.atan2(dir.x, dir.z);
            c.dash = dir.multiplyScalar(len / LEG);
          }
          return true;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Overdrive', cost: 20, cooldown: 15, range: 30,
      want: (c, _t, _d, crowd, near) => (near >= 1 || crowd >= 2) && c.haste <= 1,
      cast(ctx, c) {
        if (c.haste > 1) return false;
        c.speedBoost *= 1.7;
        c.haste *= 2.2;
        ctx.sfx.play('zap', c.center);
        ctx.fx.ring(c.pos, LIME, 5, 0.4, 3);
        let time = 0;
        let ghostT = 0;
        c.addTask((dt) => {
          time += dt;
          ghostT -= dt;
          if (ghostT <= 0 && nearCam(ctx, c.pos, 60)) {
            ghostT = 0.12;
            afterimage(ctx, c, LIME, 0.4, 0.3);
          }
          if (Math.random() < dt * 25) ctx.glow.emit({ pos: c.pos.clone().setY(c.pos.y + 0.2), count: 1, spread: 0.3, speed: 0.4, color: LIME, size: 0.3, life: 0.5, intensity: 3 });
          if (time < 6 && c.alive) return true;
          c.speedBoost /= 1.7;
          c.haste /= 2.2;
          return false;
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Bullet Time', cost: 60, cooldown: 26, range: 28,
      want: ultWant,
      cast(ctx, c) {
        const center = c.pos.clone();
        const R = 18;
        const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 18), glowMat(LIME, 0.5, 0.12));
        const clockRing = new THREE.Mesh(new THREE.RingGeometry(R * 0.96, R, 60, 1).rotateX(-Math.PI / 2), glowMat(LIME, 2, 0.6));
        const hand = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, R * 0.9).translate(0, 0, R * 0.45), glowMat(LIME, 2.5, 0.8));
        const grp = new THREE.Group();
        grp.add(dome, clockRing, hand);
        grp.position.copy(center).setY(center.y + 0.2);
        ctx.sfx.play('arcane', center);
        ctx.sfx.play('zap', center, 0.6);
        for (const a of ctx.sim.hostilesNear(c, center, R)) {
          a.slow = Math.max(a.slow, 5);
          a.stun = Math.max(a.stun, 0.6);
        }
        let shots = 0;
        let acc = 0;
        ctx.fx.add(grp, 3.4, (k, dt) => {
          grp.scale.setScalar(Math.min(1, k * 8) * (k > 0.9 ? (1 - k) * 10 : 1));
          hand.rotation.y = -k * Math.PI * 4;
          acc += dt;
          while (acc > 0.09 && shots < 32 && k > 0.08 && c.alive) {
            acc -= 0.09;
            shots++;
            const targets = ctx.sim.hostilesNear(c, center, R);
            if (!targets.length) break;
            const tgt = targets[Math.floor(Math.random() * targets.length)];
            tgt.slow = Math.max(tgt.slow, 1);
            tempoShot(ctx, c, shots % 2 ? c.muzzle() : c.offMuzzle(), tgt, tgt.center, 11, 6);
            c.recoil = 1;
            c.castPose = 1;
            c.faceToward(tgt.pos, 0.1, 10);
            if (shots % 3 === 0) ctx.sfx.play('laser', c.center, 0.35);
          }
        });
        return true;
      },
    },
  ],
};

// ===================================================================== Seismic

const PALE = 0xdfe8ff;
/** Effects use a dimmer steel blue so near-white blasts don't flood the bloom. */
const QUAKE = 0x6f8cc8;

function rockSpike(ctx: Ctx, at: THREE.Vector3, h = 1.8): void {
  const m = new THREE.Mesh(new THREE.ConeGeometry(0.45 + Math.random() * 0.3, h, 5), new THREE.MeshStandardMaterial({ color: 0x6a7080, roughness: 0.9, flatShading: true }));
  m.position.copy(at);
  m.rotation.set((Math.random() - 0.5) * 0.6, Math.random() * Math.PI, (Math.random() - 0.5) * 0.6);
  m.castShadow = true;
  const y0 = at.y;
  ctx.fx.add(m, 1.1, (k, _dt, o) => {
    const up = k < 0.15 ? k / 0.15 : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    o.position.y = y0 - h * 0.5 + up * h * 0.5;
  });
}

const seismic: Discipline = {
  id: 'seismic',
  name: 'Seismic',
  school: 'Vibration & Stone',
  weaponName: 'Quake Hammer',
  color: PALE,
  css: '#eef3ff',
  pose: 'hammer',
  prefRange: 3.4,
  buildWeapon: quakeHammer,
  abilities: [
    {
      key: 'LMB', name: 'Hammer Blow', cost: 5, cooldown: 1.0, range: 4.5,
      cast(ctx, c, t) {
        c.swing = 1;
        // Strike where the target stands if it is within reach, else just ahead.
        const ahead = c.pos.clone().addScaledVector(facing(c), 2.2);
        const at = ground(c, t && t.pos.distanceTo(c.pos) < 4.5 ? c.pos.clone().lerp(t.pos, 0.8) : ahead);
        later(ctx, () => {
          if (!c.alive) return;
          explode(ctx, c, at.clone().setY(at.y + 0.4), { radius: 3.2, damage: 30, color: QUAKE, color2: 0x101a2c, force: 7, stun: 0.25, sound: 'hit', dmgColor: '#e6eeff' });
          ctx.smoke.emit({ pos: at, count: 8, speed: 3, spread: 0.6, color: 0x6a6e78, size: 0.9, sizeEnd: 2.2, life: 0.8, drag: 3 });
        }, 120);
        return true;
      },
    },
    {
      key: 'Q', name: 'Resonant Wave', cost: 16, cooldown: 6, range: 20,
      want: (_c, _t, d, crowd) => d > 4 || crowd >= 2,
      cast(ctx, c, t, at) {
        c.swing = 1;
        const dir = aimAt(t, at).sub(c.pos).setY(0).normalize();
        const start = c.pos.clone();
        const hit = new Set<Actor>();
        let dist = 1.5;
        let acc = 0;
        ctx.sfx.play('shock', c.center);
        c.addTask((dt) => {
          acc += dt;
          while (acc > 0.035) {
            acc -= 0.035;
            dist += 1.1;
            const p = start.clone().addScaledVector(dir, dist);
            if (!c.realm.contains(p.x, p.z, 1)) return false;
            p.y = c.realm.height(p.x, p.z);
            if (Math.round(dist) % 2 === 0) rockSpike(ctx, p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5)));
            ctx.fx.ring(p, QUAKE, 2.2, 0.35, 1.5);
            ctx.smoke.emit({ pos: p, count: 1, speed: 2, spread: 0.5, color: 0x5a5e68, size: 0.8, sizeEnd: 1.8, life: 0.6, drag: 3 });
            for (const a of ctx.sim.hostilesNear(c, p.clone().setY(p.y + 1), 2.6)) {
              if (hit.has(a)) continue;
              hit.add(a);
              // Against a sparring partner the stun is shorter (no stun-locks in spars).
              a.stun = Math.max(a.stun, a.duelWith === c ? 0.4 : 0.6);
              ctx.sim.hurt(a, 30, c, { color: '#e6eeff', knock: dir.clone().multiplyScalar(3).setY(10) });
            }
          }
          return dist < 22;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Harmonic Field', cost: 22, cooldown: 12, range: 8,
      want: (_c, _t, d, _crowd, near) => near >= 2 || d < 6,
      cast(ctx, c) {
        const R = 9;
        ctx.sfx.play('shock', c.center, 0.7);
        let time = 0;
        let pulse = 0;
        // The field's vibration also deflects part of incoming blows.
        armorBuff(c, 0.15, 5);
        c.addTask((dt) => {
          time += dt;
          pulse -= dt;
          if (pulse <= 0) {
            pulse = 0.4;
            ctx.fx.ring(c.pos.clone(), QUAKE, R, 0.4, 1.4);
            for (const a of ctx.sim.hostilesNear(c, c.center, R)) {
              a.stun = Math.max(a.stun, a.duelWith === c ? 0.05 : 0.1);
              ctx.sim.hurt(a, 8, c, { color: '#e6eeff', silent: true });
              if (!a.held && !a.airborne) {
                a.pos.x += (Math.random() - 0.5) * 0.3;
                a.pos.z += (Math.random() - 0.5) * 0.3;
              }
              if (Math.random() < 0.5) ctx.glow.emit({ pos: a.center, count: 4, spread: a.radius, speed: 2, color: QUAKE, size: 0.25, life: 0.3, intensity: 3 });
            }
            if (nearCam(ctx, c.pos, 30)) ctx.shake = Math.max(ctx.shake, 0.08);
          }
          return time < 5 && c.alive;
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Earthshatter', cost: 60, cooldown: 26, range: 10,
      want: ultWant,
      cast(ctx, c, t) {
        const land = ground(c, t ? t.pos.clone() : c.pos.clone());
        if (!c.realm.contains(land.x, land.z, 3)) return false;
        const from = c.pos.clone();
        c.held = true;
        ctx.sfx.play('jump', c.center);
        let time = 0;
        const UP = 0.75;
        c.addTask((dt) => {
          time += dt;
          const k = Math.min(1, time / UP);
          if (c.alive) {
            c.pos.lerpVectors(from, land, k);
            c.pos.y += Math.sin(k * Math.PI) * 9;
            c.swing = k > 0.7 ? 1 : 0;
          }
          if (k < 1 && c.alive) return true;
          c.held = false;
          if (!c.alive) return false;
          // Impact.
          explode(ctx, c, land.clone().setY(land.y + 0.5), { radius: 9, damage: 60, color: QUAKE, color2: 0x101a2c, force: 14, stun: 1.2, sound: 'bigboom', dmgColor: '#e6eeff' });
          if (nearCam(ctx, land, 90)) ctx.shake = Math.max(ctx.shake, 0.6);
          // Fissures radiating out.
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
            const len = 8 + Math.random() * 6;
            const p = land.clone().add(new THREE.Vector3(Math.cos(a) * len * 0.5, 0.12, Math.sin(a) * len * 0.5));
            p.y = c.realm.height(p.x, p.z) + 0.12;
            const crack = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.35), glowMat(QUAKE, 2.5, 0.9));
            crack.position.copy(p);
            crack.rotation.y = -a;
            ctx.fx.add(crack, 3, (kk, _dt, o) => (((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - kk) * 0.9));
            for (let s = 0; s < 3; s++) {
              const q = land.clone().add(new THREE.Vector3(Math.cos(a) * (3 + s * 3), 0, Math.sin(a) * (3 + s * 3)));
              if (c.realm.contains(q.x, q.z, 1)) later(ctx, () => rockSpike(ctx, ground(c, q), 2.6), s * 90);
            }
          }
          // Aftershocks.
          for (let w = 1; w <= 3; w++) {
            later(ctx, () => {
              if (!c.alive) return;
              const r = 9 + w * 4;
              ctx.fx.ring(land.clone(), QUAKE, r, 0.6, 2);
              for (const a of ctx.sim.hostilesNear(c, land, r)) {
                if (a.pos.distanceTo(land) < r - 5) continue;
                a.stun = Math.max(a.stun, 0.5);
                ctx.sim.hurt(a, 22, c, { color: '#e6eeff', knock: a.pos.clone().sub(land).setY(0).normalize().multiplyScalar(5).setY(8) });
              }
              ctx.sfx.play('explosion', land, 0.5);
              if (nearCam(ctx, land, 90)) ctx.shake = Math.max(ctx.shake, 0.3);
            }, w * 280);
          }
          return false;
        });
        return true;
      },
    },
  ],
};

// ================================================================== Wildcaller

const SPIRIT = 0x4dff7a;

function wolf(ctx: Ctx, c: Person, at: THREE.Vector3, life: number): void {
  const b = wolfBody(SPIRIT);
  ctx.sim.summonMinion(ctx, {
    owner: c, kind: 'wolf', name: 'Spirit Wolf', body: b.body, animate: b.animate,
    hp: 90, life, speed: 8.5, damage: 7, reach: 2, attackEvery: 0.8, radius: 0.6, height: 1.2, color: SPIRIT, taunt: 0.85,
  }, at);
}

const wildcaller: Discipline = {
  id: 'wildcaller',
  name: 'Wildcaller',
  school: 'Spirits & the Hunt',
  weaponName: 'Spirit Rifle',
  color: SPIRIT,
  css: '#6bff8f',
  pose: 'rifle',
  prefRange: 20,
  buildWeapon: spiritRifle,
  abilities: [
    {
      key: 'LMB', name: 'Spirit Round', cost: 6, cooldown: 1.0, range: 45,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dir = aimAt(t, at).sub(from).normalize();
        ctx.sfx.play('laser', from, 0.6);
        c.recoil = 1;
        ctx.fx.lights.flash(from, SPIRIT, 12, 8, 0.12);
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(140), radius: 0.18, life: 0.5, gravity: 0, owner: c, pierce: 0,
          mesh: bolt(SPIRIT, 0.09, 8),
          trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 1, speed: 0.1, color: SPIRIT, size: 0.25, life: 0.3, intensity: 3 }),
          onHit: (_pp, a) => ctx.sim.hurt(a, a.duelWith === c ? 44 : 38, c, { color: '#a8ffbe' }),
          onImpact: (_pp, pt) => ctx.glow.emit({ pos: pt, count: 10, speed: 4, color: SPIRIT, size: 0.3, life: 0.35, intensity: 3 }),
        });
        return true;
      },
    },
    {
      key: 'Q', name: 'Piercing Shot', cost: 18, cooldown: 7, range: 50,
      want: (_c, t, _d, crowd) => crowd >= 2 || t.maxHp >= 150 || Math.random() < 0.4,
      cast(ctx, c, t, at) {
        const aim = aimAt(t, at);
        let time = 0;
        ctx.sfx.play('arcane', c.center, 0.6);
        c.addTask((dt) => {
          time += dt;
          c.castPose = 1;
          if (t?.alive) c.faceToward(t.pos, dt, 12);
          const m = c.muzzle();
          for (let i = 0; i < 2; i++) {
            const o = new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2);
            ctx.glow.emit({ pos: m.clone().add(o), count: 1, vel: o.multiplyScalar(-4), speed: 0, color: SPIRIT, size: 0.25, life: 0.25, intensity: 3, drag: 0 });
          }
          if (time < 0.45 && c.alive) return true;
          if (!c.alive) return false;
          const from = c.muzzle();
          const dir = (t?.alive ? t.center.clone() : aim).sub(from).normalize();
          const to = from.clone().addScaledVector(dir, 60);
          ctx.fx.beam(from, to, SPIRIT, 0.25, 0.4, 3);
          ctx.fx.beam(from, to, 0xffffff, 0.08, 0.3, 3);
          ctx.fx.lights.flash(from, SPIRIT, 30, 20, 0.25);
          ctx.sfx.play('beam', from, 0.7);
          c.recoil = 1;
          const line = new THREE.Line3(from, to);
          const closest = new THREE.Vector3();
          for (const a of ctx.sim.actors) {
            if (!c.hostileTo(a)) continue;
            line.closestPointToPoint(a.center, true, closest);
            if (closest.distanceTo(a.center) < 1.2 + a.radius) {
              ctx.sim.hurt(a, 55, c, { color: '#a8ffbe', knock: dir.clone().multiplyScalar(6) });
              ctx.glow.emit({ pos: a.center, count: 18, speed: 5, color: SPIRIT, size: 0.35, life: 0.4, intensity: 3 });
            }
          }
          return false;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Spirit Wolves', cost: 26, cooldown: 16, range: 35,
      // Wolves never join a spar, so don't waste the call on one.
      allow: (c) => c.summons < 2 && !c.duelWith,
      cast(ctx, c) {
        ctx.sfx.play('summon', c.center);
        for (const side of [-1, 1]) wolf(ctx, c, besideCaster(c, side, 2.2), 16);
        return true;
      },
    },
    {
      key: 'R', name: 'Call of the Wild', cost: 60, cooldown: 30, range: 30,
      want: ultWant,
      cast(ctx, c, t) {
        const at = ground(c, t ? c.pos.clone().lerp(t.pos, 0.4) : c.pos.clone().addScaledVector(facing(c), 5));
        if (!c.realm.contains(at.x, at.z, 3)) at.copy(c.pos);
        ctx.sfx.play('summon', at);
        ctx.sfx.play('bigboom', at, 0.4);
        ctx.fx.beam(at.clone().setY(at.y + 80), at, SPIRIT, 1.2, 1, 3);
        ctx.fx.ring(at, SPIRIT, 9, 0.9, 2.5);
        later(ctx, () => {
          if (!c.alive) return;
          const b = bearBody(SPIRIT);
          ctx.sim.summonMinion(ctx, {
            owner: c, kind: 'bear', name: 'Great Spirit Bear', body: b.body, animate: b.animate,
            hp: 420, life: 18, speed: 4.5, damage: 30, reach: 3.4, attackEvery: 1.6, radius: 1.4, height: 3, color: SPIRIT, taunt: 0.6,
            attack: (cx, m, tgt) => {
              const p = m.pos.clone().addScaledVector(facing(m), 2.4);
              p.y = m.realm.height(p.x, p.z) + 0.5;
              explode(cx, c, p, { radius: 4, damage: 30, color: SPIRIT, color2: 0x003a10, force: 9, stun: 0.4, sound: 'explosion', dmgColor: '#a8ffbe' });
              void tgt;
            },
          }, at);
          for (const side of [-1, 1]) wolf(ctx, c, ground(c, at.clone().add(new THREE.Vector3(side * 3, 0, 2))), 14);
        }, 500);
        return true;
      },
    },
  ],
};


export const EXTENDED_DISCIPLINES: Discipline[] = [bastion, phantom, tempo, seismic, wildcaller];
