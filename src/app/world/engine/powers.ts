import * as THREE from 'three';
import type { Ctx } from './ctx';
import { turn, type Actor } from './actor';
import { disposeShared, glowMat } from './effects';
import { runeTexture } from './realm';
import { eclipseScythe, forgeCannon, mindGauntlets, runeblade, tempestStaff } from './weapons';
import { aimAt, bolt, decal, explode, ground, later, reticle, type Discipline } from './power-kit';
import { EXTENDED_DISCIPLINES } from './powers-ext';

export type { Ability, Discipline } from './power-kit';
export { explode } from './power-kit';
/** The shimmering bubble of the arcane barrier. */
export const barrierMat = () =>
  new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x6aa8ff).multiplyScalar(2) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1. - abs(dot(vN, vV)), 2.5); float hex = step(0.92, fract(vP.y*6. + uTime*0.5))*0.5;
      gl_FragColor = vec4(uColor, f*0.9 + hex*0.25); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

const fireTrail = (ctx: Ctx, pos: THREE.Vector3, k = 1) => {
  ctx.glow.emit({ pos, count: Math.round(3 * k), speed: 0.8, spread: 0.15 * k, color: 0xffc04a, color2: 0xff2a00, size: 0.7 * k, sizeEnd: 0.1, life: 0.35, intensity: 3, sprite: 'flame' });
  if (Math.random() < 0.3) ctx.smoke.emit({ pos, count: 1, speed: 0.3, color: 0x3a3440, size: 0.6 * k, sizeEnd: 1.4 * k, life: 0.8, gravity: -1.5 });
};

// ------------------------------------------------------------------- Elemental

const elemental: Discipline = {
  id: 'elemental',
  name: 'Elemental',
  school: 'Storm & Flame',
  weaponName: 'Tempest Staff',
  color: 0xff7a2f,
  css: '#ff8a3d',
  pose: 'staff',
  prefRange: 16,
  buildWeapon: tempestStaff,
  abilities: [
    {
      key: 'LMB', name: 'Fireball', cost: 8, cooldown: 0.9, range: 30,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dir = aimAt(t, at).sub(from).normalize();
        ctx.sfx.play('fire', from);
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(32), radius: 0.3, life: 2.5, gravity: 1, owner: c, pierce: 0, mesh: bolt(0xff6a1a, 0.32, 1.4),
          trail: (pp) => fireTrail(ctx, pp.pos),
          onImpact: (_pp, pt) => explode(ctx, c, pt, { radius: 3.4, damage: 27, color: 0xff6a1a, color2: 0x441100, force: 8, sound: 'explosion', burn: 6 }),
        });
        return true;
      },
    },
    {
      key: 'Q', name: 'Ice Lance', cost: 16, cooldown: 4, range: 40,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dir = aimAt(t, at).sub(from).normalize();
        const g = new THREE.Group();
        const spear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.6, 6), glowMat(0x9be8ff, 2.5, 0.9));
        spear.rotation.x = Math.PI / 2;
        g.add(spear);
        ctx.sfx.play('ice', from);
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(60), radius: 0.35, life: 1.2, gravity: 0, owner: c, pierce: 6, mesh: g,
          trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 3, speed: 0.6, spread: 0.1, color: 0xcff6ff, color2: 0x2a7aff, size: 0.35, life: 0.5, intensity: 2.5, sprite: 'shard' }),
          onHit: (_pp, a) => {
            a.slow = Math.max(a.slow, 2);
            ctx.sim.hurt(a, 32, c, { color: '#aee9ff' });
            ctx.glow.emit({ pos: a.center, count: 18, speed: 5, color: 0xcff6ff, size: 0.35, life: 0.5, intensity: 2.5, sprite: 'shard' });
          },
          onImpact: (_pp, pt) => {
            const shards = new THREE.Group();
            for (let i = 0; i < 8; i++) {
              const h = 0.6 + Math.random() * 1.5;
              const s = new THREE.Mesh(new THREE.ConeGeometry(0.15 + Math.random() * 0.15, h, 5), new THREE.MeshStandardMaterial({ color: 0xbfefff, emissive: 0x3aa0ff, emissiveIntensity: 0.8, roughness: 0.1, transparent: true, opacity: 0.85 }));
              s.position.set((Math.random() - 0.5) * 1.6, h / 2 - 0.2, (Math.random() - 0.5) * 1.6);
              s.rotation.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
              shards.add(s);
            }
            shards.position.copy(pt);
            ctx.fx.add(shards, 2, (k, _dt, o) => o.scale.setScalar(Math.max(0.01, k < 0.1 ? k / 0.1 : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1)));
            ctx.sfx.play('ice', pt, 0.5);
          },
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Chain Lightning', cost: 24, cooldown: 6, range: 30,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        ctx.sfx.play('zap', from);
        if (!t) {
          ctx.fx.lightning(from, at, 0x8fd0ff);
          return true;
        }
        const visited = new Set<Actor>();
        let cur: Actor | null = t;
        let src = from;
        let dmg = 40;
        for (let i = 0; i < 6 && cur; i++) {
          visited.add(cur);
          const target: Actor = cur;
          const tpos = target.center.clone();
          const s = src.clone();
          const d = dmg;
          later(ctx, () => {
            ctx.fx.lightning(s, tpos, 0x8fd0ff, 0.3, 0.07);
            ctx.fx.lights.flash(tpos, 0x8fd0ff, 30, 14, 0.25);
            ctx.glow.emit({ pos: tpos, count: 22, speed: 6, color: 0xdff1ff, color2: 0x3366ff, size: 0.3, life: 0.35, intensity: 3 });
            if (target.alive) {
              target.stun = Math.max(target.stun, 0.3);
              ctx.sim.hurt(target, d, c, { color: '#bfe3ff' });
            }
            if (i > 0) ctx.sfx.play('zap', tpos, 0.5);
          }, i * 70);
          src = tpos;
          dmg *= 0.92;
          cur = ctx.sim.nearestHostile(c, tpos, 13, visited);
        }
        return true;
      },
    },
    {
      key: 'R', name: 'Meteor Storm', cost: 60, cooldown: 24, range: 40,
      cast(ctx, c, t, at) {
        const center = ground(c, t ? t.pos : at);
        const r = 11;
        const zone = decal(center, r, reticle(), 0xff5522, 1.5);
        ctx.fx.add(zone, 3.6, (k, _dt, o) => {
          o.rotation.y += 0.01;
          ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.9;
        });
        for (let i = 0; i < 14; i++) {
          later(ctx, () => {
            const a = Math.random() * Math.PI * 2;
            const rr = Math.sqrt(Math.random()) * (r - 1);
            const target = ground(c, new THREE.Vector3(center.x + Math.cos(a) * rr, 0, center.z + Math.sin(a) * rr));
            const start = target.clone().add(new THREE.Vector3(-25 + Math.random() * 10, 55, -15 + Math.random() * 10));
            const vel = target.clone().sub(start).normalize().multiplyScalar(48);
            const m = new THREE.Group();
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xff4a10, emissiveIntensity: 2.5, flatShading: true }));
            m.add(rock, new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), glowMat(0xff5a10, 2, 0.5)));
            ctx.projectiles.spawn({
              pos: start, vel, radius: 0.8, life: 4, gravity: 0, owner: c, pierce: 99, mesh: m,
              onUpdate: () => {
                rock.rotation.x += 0.2;
                rock.rotation.y += 0.13;
              },
              trail: (pp) => fireTrail(ctx, pp.pos, 2.2),
              onImpact: (_pp, pt) => explode(ctx, c, pt, { radius: 5, damage: 60, color: 0xff5a10, color2: 0x330800, force: 11, sound: 'bigboom', burn: 9 }),
            });
          }, 500 + i * 190);
        }
        return true;
      },
    },
  ],
};

// --------------------------------------------------------------------- Psychic

function tether(ctx: Ctx): THREE.Mesh {
  const line = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), glowMat(0xff4fd8, 3, 0.7));
  ctx.scene.add(line);
  return line;
}

const psychic: Discipline = {
  id: 'psychic',
  name: 'Psychic',
  school: 'Mind over Matter',
  weaponName: 'Mind Gauntlets',
  color: 0xff4fd8,
  css: '#ff6fe0',
  pose: 'fist',
  prefRange: 13,
  buildWeapon: mindGauntlets,
  abilities: [
    {
      key: 'LMB', name: 'Psi Bolt', cost: 5, cooldown: 0.45, range: 32,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dir = aimAt(t, at).sub(from).normalize();
        ctx.sfx.play('psi', from, 0.6);
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(48), radius: 0.22, life: 2, gravity: 0, owner: c, pierce: 0, homing: 4, target: t,
          mesh: bolt(0xff4fd8, 0.16, 2.5),
          trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 2, speed: 0.3, color: 0xff8af0, color2: 0x6a1aff, size: 0.3, life: 0.3, intensity: 3 }),
          onHit: (_pp, a) => ctx.sim.hurt(a, 19, c, { color: '#ff9df5' }),
          onImpact: (_pp, pt) => ctx.glow.emit({ pos: pt, count: 12, speed: 4, color: 0xff8af0, size: 0.3, life: 0.3, intensity: 3 }),
        });
        return true;
      },
    },
    {
      key: 'Q', name: 'Telekinetic Hurl', cost: 18, cooldown: 6, range: 26,
      cast(ctx, c, t) {
        if (!t || t.held) return false;
        if (t.height > 3.5) {
          ctx.sim.hurt(t, 30, c, { color: '#ff9df5' });
          t.stun = Math.max(t.stun, 1);
          ctx.fx.sphere(t.center, 0xff4fd8, 3, 0.4, 2);
          return true;
        }
        t.held = true;
        t.airborne = false;
        const base = t.pos.clone();
        const line = tether(ctx);
        let time = 0;
        ctx.sfx.play('psi', t.center);
        c.addTask((dt) => {
          time += dt;
          const lift = Math.min(1, time / 1.1);
          if (t.alive) {
            t.pos.set(base.x + Math.sin(time * 40) * 0.04, base.y + lift * lift * 4, base.z);
            t.center.copy(t.pos).setY(t.pos.y + t.height * 0.5);
          }
          const hand = c.muzzle();
          line.position.copy(hand);
          line.lookAt(t.center);
          const w = 0.03 + Math.sin(time * 20) * 0.01;
          line.scale.set(w, w, hand.distanceTo(t.center));
          if (Math.random() < 0.6) ctx.glow.emit({ pos: t.center, count: 2, spread: 0.8, speed: 0.5, color: 0xff8af0, color2: 0x6a1aff, size: 0.4, life: 0.5, intensity: 2.5 });
          // A sparring partner is held only briefly.
          if (time < (t.duelWith === c ? 0.6 : 1.3) && t.alive && c.alive) return true;
          ctx.scene.remove(line);
          line.geometry.dispose();
          t.held = false;
          if (t.alive) {
            const dir = t.pos.clone().sub(c.pos).setY(0).normalize();
            t.airborne = true;
            t.flung = true;
            // A sparring partner is set down nearby rather than hurled across (or off) the realm.
            const spar = t.duelWith === c;
            t.vel.copy(dir).multiplyScalar(spar ? 9 : 24).setY(spar ? 5 : 7);
            ctx.sim.hurt(t, 18, c, { color: '#ff9df5' });
            ctx.sfx.play('shock', t.center, 0.6);
          }
          return false;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Psionic Shockwave', cost: 28, cooldown: 8, range: 9,
      cast(ctx, c) {
        const p = c.center.clone();
        ctx.sfx.play('shock', p);
        for (const a of ctx.sim.hostilesNear(c, p, 12)) {
          const k = 1 - a.center.distanceTo(p) / 14;
          const dir = a.center.clone().sub(p).setY(0).normalize().multiplyScalar(17 * k);
          dir.y = 6 * k + 2;
          ctx.sim.hurt(a, 32 * (0.5 + k * 0.5), c, { color: '#ff9df5', knock: dir });
          a.stun = Math.max(a.stun, 0.55);
        }
        for (let i = 0; i < 3; i++) later(ctx, () => ctx.fx.ring(c.pos.clone(), i ? 0xb36bff : 0xff4fd8, 13 - i * 3, 0.6), i * 80);
        ctx.fx.sphere(p, 0xff4fd8, 5, 0.4, 1.6);
        ctx.glow.emit({ pos: p, count: 100, speed: 15, spread: 0.5, color: 0xff8af0, color2: 0x4a1aff, size: 0.4, life: 0.6, intensity: 2.5, drag: 3 });
        ctx.fx.lights.flash(p, 0xff4fd8, 40, 25, 0.5);
        return true;
      },
    },
    {
      key: 'R', name: 'Mind Crush', cost: 60, cooldown: 22, range: 18,
      cast(ctx, c, t, at) {
        const center = t ? t.pos.clone() : at.clone();
        const victims = ctx.sim.hostilesNear(c, center, 16).filter((a) => !a.held);
        if (!victims.length) return false;
        ctx.sfx.play('psi', center);
        ctx.sfx.play('summon', center, 0.5);
        ctx.fx.ring(center, 0xff4fd8, 16, 1.2, 2);
        const base = victims.map((a) => a.pos.clone());
        for (const a of victims) a.held = true;
        let time = 0;
        c.addTask((dt) => {
          time += dt;
          const lift = Math.min(1, time / 1.3);
          victims.forEach((a, i) => {
            if (!a.alive) return;
            a.pos.set(base[i].x + Math.sin(time * 30 + i) * 0.05 * lift, base[i].y + lift * lift * 6, base[i].z);
            a.center.copy(a.pos).setY(a.pos.y + a.height * 0.5);
            if (Math.random() < 0.5) ctx.glow.emit({ pos: a.center, count: 2, spread: a.radius, speed: 1, color: 0xff8af0, color2: 0x6a1aff, size: 0.5, life: 0.5, intensity: 2.5 });
          });
          if (time < 1.5) return true;
          for (const a of victims) {
            a.held = false;
            if (!a.alive) continue;
            a.airborne = true;
            a.flung = true;
            a.vel.set(0, -40, 0);
            ctx.sim.hurt(a, 60, c, { color: '#ff9df5' });
          }
          ctx.sfx.play('bigboom', center, 0.8);
          later(ctx, () => victims.forEach((a) => ctx.fx.ring(a.pos.clone(), 0xff4fd8, 5, 0.6)), 150);
          return false;
        });
        return true;
      },
    },
  ],
};

// ---------------------------------------------------------------------- Arcane

const arcane: Discipline = {
  id: 'arcane',
  name: 'Arcane',
  school: 'Runes & Starlight',
  weaponName: 'Runeblade',
  color: 0x6aa8ff,
  css: '#7fb4ff',
  pose: 'blade',
  prefRange: 9,
  buildWeapon: runeblade,
  abilities: [
    {
      key: 'LMB', name: 'Arcane Crescent', cost: 6, cooldown: 0.8, range: 22,
      cast(ctx, c, t, at) {
        c.swing = 1;
        const from = c.center.clone().add(new THREE.Vector3(Math.sin(c.yaw) * 0.8, 0.2, Math.cos(c.yaw) * 0.8));
        const dir = aimAt(t, at).sub(from).normalize();
        const geo = new THREE.RingGeometry(1.1, 1.6, 28, 1, -Math.PI * 0.42, Math.PI * 0.84).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
        const m = new THREE.Group();
        const crescent = new THREE.Mesh(geo, glowMat(0x6aa8ff, 3.5, 0.9));
        crescent.rotation.z = (Math.random() - 0.5) * 0.8;
        m.add(crescent);
        ctx.sfx.play('slash', from);
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(30), radius: 1.1, life: 0.8, gravity: 0, owner: c, pierce: 99, mesh: m,
          trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 2, spread: 1.1, speed: 0.5, color: 0xaed0ff, color2: 0x3a3aff, size: 0.3, life: 0.4, intensity: 3, sprite: 'star' }),
          onHit: (pp, a) => ctx.sim.hurt(a, 24, c, { color: '#a9c9ff', knock: pp.vel.clone().normalize().multiplyScalar(4) }),
          onUpdate: (pp) => {
            m.scale.setScalar(0.6 + (0.8 - pp.life) * 0.8);
            (crescent.material as THREE.MeshBasicMaterial).opacity = Math.min(1, pp.life / 0.25);
          },
        });
        return true;
      },
    },
    {
      key: 'Q', name: 'Blink', cost: 16, cooldown: 5, range: 40,
      cast(ctx, c, t) {
        if (!t) return false;
        const d = c.pos.distanceTo(t.pos);
        let dest: THREE.Vector3;
        if (d < 5) dest = c.pos.clone().add(c.pos.clone().sub(t.pos).setY(0).normalize().multiplyScalar(12));
        else {
          const a = Math.random() * Math.PI * 2;
          dest = t.pos.clone().add(new THREE.Vector3(Math.cos(a) * 7, 0, Math.sin(a) * 7));
        }
        if (!c.realm.contains(dest.x, dest.z, 2)) return false;
        dest = ground(c, dest);
        const burst = (at: THREE.Vector3) => {
          ctx.glow.emit({ pos: at, count: 50, speed: 5, spread: 0.6, color: 0xaed0ff, color2: 0x4a2aff, size: 0.45, life: 0.6, intensity: 3, sprite: 'star' });
          ctx.fx.sphere(at, 0x6aa8ff, 1.6, 0.3, 3);
        };
        burst(c.center.clone());
        for (let i = 0; i < 10; i++) ctx.glow.emit({ pos: c.center.clone().lerp(dest.clone().setY(dest.y + 0.9), i / 10), count: 3, speed: 0.6, spread: 0.3, color: 0x9fc4ff, size: 0.35, life: 0.5, intensity: 2.5 });
        ctx.sfx.play('blink', c.center);
        c.teleport(dest);
        burst(c.center.clone());
        return true;
      },
    },
    {
      key: 'E', name: 'Aegis Barrier', cost: 26, cooldown: 14, range: 30,
      cast(ctx, c) {
        if (c.shield > 0) return false;
        c.shield = 80;
        const bubble = new THREE.Mesh(
          new THREE.SphereGeometry(1.25, 24, 16),
          barrierMat(),
        );
        bubble.position.y = c.height * 0.5;
        c.group.add(bubble);
        ctx.sfx.play('arcane', c.center);
        ctx.fx.ring(c.pos, 0x6aa8ff, 4, 0.6);
        let time = 0;
        c.addTask((dt) => {
          time += dt;
          (bubble.material as THREE.ShaderMaterial).uniforms['uTime'].value = time;
          if (c.shield > 0 && time < 8 && c.alive) return true;
          c.shield = 0;
          c.group.remove(bubble);
          bubble.geometry.dispose();
          ctx.glow.emit({ pos: c.center, count: 40, speed: 6, spread: 1.2, color: 0xaed0ff, color2: 0x3a3aff, size: 0.35, life: 0.6, intensity: 3, sprite: 'shard' });
          return false;
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Starfall Sigil', cost: 60, cooldown: 22, range: 30,
      cast(ctx, c) {
        const center = ground(c, c.pos);
        const R = 10;
        for (const [r, col, sp] of [[R, 0x6aa8ff, 0.4], [R * 0.55, 0xc6b0ff, -0.9]] as const) {
          const d = decal(center, r, runeTexture(), col, 2.5);
          ctx.fx.add(d, 5.5, (k, dt, o) => {
            o.rotation.y += dt * sp;
            ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k < 0.1 ? k / 0.1 : k > 0.85 ? (1 - k) / 0.15 : 1;
          });
        }
        ctx.sfx.play('summon', center);
        let time = 0;
        let acc = 0;
        c.addTask((dt) => {
          time += dt;
          acc += dt;
          while (acc > 0.13 && time > 0.5) {
            acc -= 0.13;
            const a = Math.random() * Math.PI * 2;
            const from = center.clone().add(new THREE.Vector3(Math.cos(a) * R * 0.7, 9 + Math.random() * 3, Math.sin(a) * R * 0.7));
            const target = ctx.sim.nearestHostile(c, center, 40);
            const aimPt = target ? target.center : ground(c, center.clone().add(new THREE.Vector3((Math.random() - 0.5) * R * 1.6, 0, (Math.random() - 0.5) * R * 1.6)));
            ctx.projectiles.spawn({
              pos: from, vel: aimPt.clone().sub(from).normalize().multiplyScalar(26), radius: 0.3, life: 3, gravity: 0, owner: c, pierce: 0, homing: target ? 5 : 0, target,
              mesh: bolt(0x9fc4ff, 0.18, 3),
              trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 2, speed: 0.2, color: 0xcfe0ff, color2: 0x5a3aff, size: 0.35, life: 0.4, intensity: 3 }),
              onHit: (_pp, h) => ctx.sim.hurt(h, 18, c, { color: '#a9c9ff' }),
              onImpact: (_pp, pt) => ctx.glow.emit({ pos: pt, count: 14, speed: 4, color: 0xcfe0ff, size: 0.35, life: 0.4, intensity: 3 }),
            });
          }
          return time < 5.5 && c.alive;
        });
        return true;
      },
    },
  ],
};

// -------------------------------------------------------------------- Engineer

function plasmaBolt(ctx: Ctx, owner: Actor, from: THREE.Vector3, dir: THREE.Vector3, dmg: number, color = 0xffc861): void {
  ctx.projectiles.spawn({
    pos: from.clone(), vel: dir.clone().multiplyScalar(75), radius: 0.15, life: 1, gravity: 0, owner, pierce: 0,
    mesh: bolt(color, 0.1, 5),
    onHit: (_pp, a) => ctx.sim.hurt(a, dmg, owner, { color: '#ffe08a' }),
    onImpact: (_pp, pt) => ctx.glow.emit({ pos: pt, count: 6, speed: 5, color: 0xffe08a, color2: 0xff5500, size: 0.2, life: 0.3, intensity: 3, gravity: 9 }),
  });
}

function buildTurret(): { group: THREE.Group; head: THREE.Group; muzzle: THREE.Object3D } {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x5a5f66, metalness: 0.9, roughness: 0.4 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb07a3a, metalness: 1, roughness: 0.35 });
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.1, 6), steel);
    const a = (i / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3);
    leg.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
    group.add(leg);
  }
  const head = new THREE.Group();
  head.position.y = 1;
  group.add(head);
  head.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.32, 0.5), steel));
  for (const s of [-1, 1]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.6, 8), brass);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.11 * s, 0, 0.45);
    head.add(barrel);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), glowMat(0x39d0ff, 4));
  eye.position.set(0, 0.08, 0.25);
  head.add(eye);
  const muzzle = new THREE.Object3D();
  muzzle.position.z = 0.8;
  head.add(muzzle);
  group.traverse((o) => (o.castShadow = true));
  return { group, head, muzzle };
}

const engineer: Discipline = {
  id: 'engineer',
  name: 'Engineer',
  school: 'Forge & Circuit',
  weaponName: 'Forge Cannon',
  color: 0xffb13b,
  css: '#ffbe55',
  pose: 'cannon',
  prefRange: 18,
  buildWeapon: forgeCannon,
  abilities: [
    {
      key: 'LMB', name: 'Plasma Burst', cost: 8, cooldown: 1.1, range: 34,
      cast(ctx, c, t, at) {
        let n = 0;
        let acc = 0;
        c.addTask((dt) => {
          acc += dt;
          while (acc > 0.09 && n < 6) {
            acc -= 0.09;
            n++;
            const from = c.muzzle();
            const dir = (t && t.alive ? t.center.clone() : at.clone()).sub(from).normalize();
            dir.x += (Math.random() - 0.5) * 0.03;
            dir.y += (Math.random() - 0.5) * 0.03;
            plasmaBolt(ctx, c, from, dir.normalize(), 8);
            ctx.glow.emit({ pos: from, count: 3, speed: 2, color: 0xffe08a, size: 0.3, life: 0.12, intensity: 3 });
            ctx.sfx.play('laser', from, 0.5);
            c.recoil = 1;
          }
          return n < 6 && c.alive;
        });
        return true;
      },
    },
    {
      key: 'Q', name: 'Sentry Turret', cost: 26, cooldown: 12, range: 30,
      // Turrets never fire on a sparring partner.
      allow: (c) => !c.duelWith,
      want: (_c, _t, _d, crowd) => crowd >= 2 || Math.random() < 0.4,
      cast(ctx, c, t) {
        const toward = t ? t.pos.clone().sub(c.pos).setY(0).normalize() : new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
        const at = ground(c, c.pos.clone().addScaledVector(toward, 3).add(new THREE.Vector3(toward.z * 2, 0, -toward.x * 2)));
        const tur = buildTurret();
        tur.group.position.copy(at);
        tur.group.scale.setScalar(0.01);
        ctx.scene.add(tur.group);
        ctx.sfx.play('deploy', at);
        ctx.glow.emit({ pos: at, count: 40, speed: 5, color: 0xffd080, color2: 0xff5500, size: 0.3, life: 0.6, intensity: 3, gravity: 10, sprite: 'spark' });
        ctx.fx.ring(at, 0xffb13b, 3, 0.5);
        let time = 0;
        let cd = 0;
        const tmp = new THREE.Vector3();
        c.addTask((dt) => {
          time += dt;
          cd -= dt;
          tur.group.scale.setScalar(Math.min(1, time * 4));
          const target = ctx.sim.nearestEnemy(c, tur.muzzle.getWorldPosition(tmp), 34);
          if (target) {
            const local = tur.group.worldToLocal(target.center.clone());
            const yaw = Math.atan2(local.x, local.z);
            const d = turn(tur.head.rotation.y, yaw);
            tur.head.rotation.y += d * Math.min(1, dt * 10);
            if (cd <= 0 && Math.abs(d) < 0.25) {
              cd = 0.22;
              const from = tur.muzzle.getWorldPosition(new THREE.Vector3());
              plasmaBolt(ctx, c, from, target.center.clone().sub(from).normalize(), 6, 0x39d0ff);
              ctx.sfx.play('laser', from, 0.25);
            }
          } else tur.head.rotation.y += dt * 0.8;
          if (time < 16) return true;
          ctx.scene.remove(tur.group);
          disposeShared(tur.group);
          explode(ctx, c, at.clone().setY(at.y + 0.8), { radius: 3, damage: 20, color: 0xffb13b, force: 6, sound: 'explosion' });
          return false;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Gravity Grenade', cost: 24, cooldown: 9, range: 28,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dest = t ? t.pos.clone() : at.clone();
        const flat = dest.clone().sub(from).setY(0);
        const T = Math.max(0.6, flat.length() / 20);
        const g = 20;
        const vel = flat.divideScalar(T);
        vel.y = (dest.y - from.y + 0.5 * g * T * T) / T;
        const m = new THREE.Group();
        m.add(new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 1, roughness: 0.3 })));
        m.add(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 16), glowMat(0x7a5cff, 4)));
        ctx.sfx.play('deploy', from, 0.5);
        ctx.projectiles.spawn({
          pos: from, vel, radius: 0.2, life: 4, gravity: g, owner: c, pierce: 0, mesh: m,
          trail: (pp) => ctx.glow.emit({ pos: pp.pos, count: 2, speed: 0.3, color: 0xa08cff, size: 0.3, life: 0.4, intensity: 3 }),
          onImpact: (_pp, pt) => {
            const center = pt.clone().add(new THREE.Vector3(0, 1.5, 0));
            const grp = new THREE.Group();
            grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 14), new THREE.MeshBasicMaterial({ color: 0x000000 })));
            grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 14), glowMat(0x7a5cff, 3, 0.6)));
            grp.position.copy(center);
            ctx.sfx.play('dark', center);
            ctx.fx.add(grp, 2.2, (k, dt) => {
              grp.scale.setScalar(0.5 + Math.sin(k * Math.PI) * 1.2);
              for (const a of ctx.sim.hostilesNear(c, center, 10)) {
                if (a.held) continue;
                const to = center.clone().sub(a.center).setY(0);
                const d = to.length();
                if (d > 0.8) a.pos.addScaledVector(to.normalize(), Math.min(d, 9 * dt));
                // A sparring partner is dragged and slowed, not locked down for the whole well.
                if (a.duelWith === c) a.slow = Math.max(a.slow, 0.3);
                else a.stun = Math.max(a.stun, 0.2);
              }
              for (let i = 0; i < 3; i++) {
                const a = Math.random() * Math.PI * 2;
                const sp = new THREE.Vector3(Math.cos(a) * 6, (Math.random() - 0.5) * 4, Math.sin(a) * 6);
                ctx.glow.emit({ pos: center.clone().add(sp), count: 1, vel: sp.clone().multiplyScalar(-1.8), speed: 0, color: 0xa08cff, color2: 0x1a0a40, size: 0.35, life: 0.5, intensity: 3, drag: 0 });
              }
            });
            later(ctx, () => explode(ctx, c, center, { radius: 7, damage: 60, color: 0x8a6cff, color2: 0x1a0a40, force: 13, sound: 'bigboom', dmgColor: '#c7b8ff' }), 2200);
          },
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Orbital Lance', cost: 60, cooldown: 24, range: 40,
      cast(ctx, c, t, at) {
        const center = ground(c, t ? t.pos : at);
        const zone = decal(center, 6, reticle(), 0xff5a1a, 2);
        ctx.fx.add(zone, 3.6, (k, dt, o) => {
          o.rotation.y -= dt * 2;
          ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k < 0.9 ? 1 : (1 - k) * 10;
        });
        ctx.fx.beam(center.clone().setY(center.y + 150), center, 0xff7a3a, 0.08, 1.3, 3);
        ctx.sfx.play('deploy', center);
        later(ctx, () => {
          ctx.sfx.play('beam', center);
          const beam = new THREE.Group();
          beam.add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 160, 16, 1, true), glowMat(0xffe0c0, 1.3, 0.75)));
          beam.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 160, 24, 1, true), glowMat(0xff8a3a, 0.8, 0.25)));
          beam.position.copy(center).setY(center.y + 80);
          let tick = 0;
          ctx.fx.add(beam, 2.2, (k, dt) => {
            const w = Math.sin(Math.min(1, k * 6) * Math.PI * 0.5) * (1 - Math.max(0, k - 0.85) / 0.15);
            beam.scale.set(w, 1, w);
            ctx.glow.emit({ pos: center, count: 8, speed: 9, spread: 2, color: 0xffd090, color2: 0xff3a00, size: 0.5, life: 0.6, intensity: 3, gravity: 6, sprite: 'spark' });
            tick -= dt;
            if (tick <= 0) {
              tick = 0.15;
              for (const a of ctx.sim.hostilesNear(c, center, 5.5)) ctx.sim.hurt(a, 16, c, { color: '#ffcf8a' });
              ctx.fx.lights.flash(center.clone().setY(center.y + 2), 0xff8a3a, 22, 24, 0.2);
            }
          });
          later(ctx, () => explode(ctx, c, center, { radius: 9, damage: 70, color: 0xff7a3a, force: 15, sound: 'bigboom' }), 2100);
        }, 1300);
        return true;
      },
    },
  ],
};

// ------------------------------------------------------------------------ Void

const voidD: Discipline = {
  id: 'void',
  name: 'Void',
  school: 'Shadow & Hunger',
  weaponName: 'Eclipse Scythe',
  color: 0xa64dff,
  css: '#b36bff',
  pose: 'scythe',
  prefRange: 3.5,
  buildWeapon: eclipseScythe,
  abilities: [
    {
      key: 'LMB', name: 'Reap', cost: 4, cooldown: 0.9, range: 5,
      cast(ctx, c) {
        c.swing = 1;
        const fwd = new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
        const p = c.center.clone();
        let healed = 0;
        for (const a of ctx.sim.hostilesNear(c, p, 5)) {
          const to = a.center.clone().sub(p).setY(0);
          if (to.length() > 1 && to.normalize().dot(fwd) < Math.cos(Math.PI * 0.45)) continue;
          ctx.sim.hurt(a, 26, c, { color: '#d3a6ff', knock: to.multiplyScalar(6).setY(2) });
          healed += 3;
          ctx.glow.emit({ pos: a.center, count: 12, speed: 3, color: 0xc77dff, color2: 0x200040, size: 0.4, life: 0.5, intensity: 3 });
        }
        c.hp = Math.min(c.maxHp, c.hp + healed);
        const geo = new THREE.RingGeometry(2.4, 4.6, 36, 1, -Math.PI * 0.42, Math.PI * 0.84).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
        const arc = new THREE.Mesh(geo, glowMat(0xa64dff, 2.5, 0.8));
        arc.position.copy(p);
        const yaw = c.yaw;
        ctx.fx.add(arc, 0.28, (k, _dt, o) => {
          o.rotation.y = yaw + (1 - k) * 0.9 - 0.45;
          ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
        });
        ctx.sfx.play('slash', p);
        return true;
      },
    },
    {
      key: 'Q', name: 'Shadow Step', cost: 18, cooldown: 6, range: 16,
      cast(ctx, c, t) {
        if (!t) return false;
        const dir = t.pos.clone().sub(c.pos).setY(0);
        const dist = Math.min(16, dir.length() + 5);
        dir.normalize();
        const end = c.pos.clone().addScaledVector(dir, dist);
        if (!c.realm.contains(end.x, end.z, 2)) return false;
        const hit = new Set<Actor>();
        let time = 0;
        c.invuln = 0.35;
        ctx.sfx.play('dark', c.center, 0.7);
        c.dash = dir.multiplyScalar(dist / 0.25);
        c.addTask((dt) => {
          time += dt;
          ctx.glow.emit({ pos: c.center, count: 6, spread: 0.5, speed: 0.6, color: 0xa64dff, color2: 0x100020, size: 0.6, life: 0.5, intensity: 2.5 });
          for (const a of ctx.sim.hostilesNear(c, c.center, 2.4)) {
            if (hit.has(a)) continue;
            hit.add(a);
            a.slow = Math.max(a.slow, 1.2);
            ctx.sim.hurt(a, 40, c, { color: '#d3a6ff' });
            ctx.fx.sphere(a.center, 0xa64dff, 1.5, 0.25, 3);
          }
          if (time < 0.25) return true;
          c.dash = null;
          return false;
        });
        return true;
      },
    },
    {
      key: 'E', name: 'Void Orb', cost: 28, cooldown: 10, range: 25,
      cast(ctx, c, t, at) {
        const from = c.muzzle();
        const dir = aimAt(t, at).sub(from).setY(0).normalize();
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 14), new THREE.MeshBasicMaterial({ color: 0x000000 })));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.04, 6, 36), glowMat(0xd09cff, 3));
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 14), glowMat(0xa64dff, 2.5, 0.45)), ring);
        ctx.sfx.play('dark', from);
        let time = 0;
        ctx.projectiles.spawn({
          pos: from, vel: dir.multiplyScalar(8), radius: 0.7, life: 4.5, gravity: 0, owner: c, pierce: 999, mesh: g, ignoreGround: true,
          onUpdate: (pp, dt) => {
            time += dt;
            ring.rotation.x = time * 3;
            ring.rotation.y = time * 2;
            pp.hit.clear();
            for (const a of ctx.sim.hostilesNear(c, pp.pos, 4.5)) {
              ctx.sim.hurt(a, 40 * dt, c, { silent: true });
              a.slow = Math.max(a.slow, 0.3);
              const to = pp.pos.clone().sub(a.center).setY(0);
              if (!a.held && to.length() > 0.5) a.pos.addScaledVector(to.normalize(), 3.5 * dt);
              c.hp = Math.min(c.maxHp, c.hp + 3 * dt);
            }
            for (let i = 0; i < 2; i++) {
              const a = Math.random() * Math.PI * 2;
              const sp = new THREE.Vector3(Math.cos(a), (Math.random() - 0.5) * 0.6, Math.sin(a)).multiplyScalar(3);
              ctx.glow.emit({ pos: pp.pos.clone().add(sp), count: 1, vel: sp.clone().multiplyScalar(-2.5).add(pp.vel), speed: 0, color: 0xc77dff, color2: 0x100020, size: 0.35, life: 0.4, intensity: 2.5, drag: 0 });
            }
          },
          onImpact: (_pp, pt) => explode(ctx, c, pt, { radius: 6, damage: 40, color: 0xa64dff, color2: 0x100020, force: -6, sound: 'dark', dmgColor: '#d3a6ff' }),
        });
        return true;
      },
    },
    {
      key: 'R', name: 'Eclipse', cost: 60, cooldown: 26, range: 12,
      cast(ctx, c) {
        ctx.sfx.play('dark', c.center);
        ctx.sfx.play('bigboom', c.center, 0.4);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(13, 32, 20), new THREE.MeshBasicMaterial({ color: 0x0a0010, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
        dome.add(new THREE.Mesh(new THREE.SphereGeometry(13.1, 32, 20), glowMat(0xa64dff, 1.2, 0.18)));
        ctx.scene.add(dome);
        let time = 0;
        let pulse = 0;
        c.speedBoost = 1.35;
        c.addTask((dt) => {
          time += dt;
          dome.position.copy(c.pos);
          dome.scale.setScalar(Math.max(0.01, Math.min(1, time * 3) * (time > 7.5 ? (8 - time) * 2 : 1)));
          ctx.glow.emit({ pos: c.center, count: 3, spread: 0.8, speed: 1, color: 0xa64dff, color2: 0x100020, size: 0.5, life: 0.7, intensity: 2.5, gravity: -2 });
          pulse -= dt;
          if (pulse <= 0) {
            pulse = 0.5;
            ctx.fx.ring(c.pos, 0xa64dff, 13, 0.5, 2);
            for (const a of ctx.sim.hostilesNear(c, c.center, 13)) {
              ctx.sim.hurt(a, 18, c, { color: '#d3a6ff' });
              ctx.fx.lightning(c.center, a.center, 0xa64dff, 0.2, 0.05);
              c.hp = Math.min(c.maxHp, c.hp + 3);
            }
          }
          if (time < 8 && c.alive) return true;
          c.speedBoost = 1;
          ctx.scene.remove(dome);
          disposeShared(dome);
          return false;
        });
        return true;
      },
    },
  ],
};

export const DISCIPLINES: Discipline[] = [elemental, psychic, arcane, engineer, voidD, ...EXTENDED_DISCIPLINES];
export const disciplineById = (id: string): Discipline => DISCIPLINES.find((d) => d.id === id)!;
