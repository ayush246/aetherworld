/**
 * The universe's day: a digital sun crosses the sky every DAY_LENGTH seconds of universe
 * time. Daylight drives the lights, the sky, window and lamp glow (lit at dusk), and what
 * people do (residents head home at night; rifts open more often in the dark).
 */
import * as THREE from 'three';

/** Universe seconds in one full day. */
const DAY_LENGTH = 720;

/** Materials that glow brighter at night (windows, lamps): base colour remembered. */
const nightGlows: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[] = [];
const nightEmissive: { mat: THREE.MeshStandardMaterial; base: number }[] = [];

export function registerNightGlow(mat: THREE.Material): void {
  if (mat instanceof THREE.MeshBasicMaterial) {
    if (!nightGlows.some((g) => g.mat === mat)) nightGlows.push({ mat, base: mat.color.clone() });
  } else if (mat instanceof THREE.MeshStandardMaterial) {
    if (!nightEmissive.some((g) => g.mat === mat)) nightEmissive.push({ mat, base: mat.emissiveIntensity });
  }
}

const NIGHT_SKY = new THREE.Color(0x02030a);
const DAY_SKY = new THREE.Color(0x0a1a2e);
const NIGHT_FOG = new THREE.Color(0x060914);
/** Close to the colour of the sky at the horizon, so far land and sea melt into it. */
const DAY_FOG = new THREE.Color().setRGB(0.075, 0.2, 0.3);
const DUSK_FOG = new THREE.Color().setRGB(0.2, 0.12, 0.12);
const DUSK = new THREE.Color(0xff9a5a);
const NOON = new THREE.Color(0xfff4e6);
const MOON = new THREE.Color(0x8fb4ff);

export class DayNight {
  /** 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset. */
  phase = 0.3;
  /** 0 (night) … 1 (full day), smoothed through dawn and dusk. */
  daylight = 1;
  /** Unit vector toward the sun (below the horizon at night). */
  readonly sunDir = new THREE.Vector3(0.45, 0.8, 0.3).normalize();
  /** Unit vector toward the light that casts shadows: the sun by day, the moon by night. */
  readonly lightDir = new THREE.Vector3();
  readonly lightColor = new THREE.Color();
  lightIntensity = 2.2;
  private lastGlow = -1;

  update(simTime: number): void {
    // Start each universe mid-morning.
    this.phase = ((simTime / DAY_LENGTH + 0.3) % 1 + 1) % 1;
    const a = (this.phase - 0.25) * Math.PI * 2; // 0 at sunrise, π/2 at noon
    const elev = Math.sin(a);
    this.sunDir.set(Math.cos(a) * 0.9, elev, 0.35).normalize();
    this.daylight = THREE.MathUtils.smoothstep(elev, -0.12, 0.28);
    if (elev > -0.05) {
      this.lightDir.copy(this.sunDir);
      if (this.lightDir.y < 0.12) this.lightDir.y = 0.12;
      this.lightDir.normalize();
      // Warm at dawn and dusk, white at noon.
      this.lightColor.copy(DUSK).lerp(NOON, THREE.MathUtils.smoothstep(elev, 0.05, 0.5));
      this.lightIntensity = 0.5 + this.daylight * 2.0;
    } else {
      // Moonlight from the opposite side of the sky.
      this.lightDir.set(-this.sunDir.x, Math.max(0.35, -this.sunDir.y), -0.3).normalize();
      this.lightColor.copy(MOON);
      this.lightIntensity = 0.55;
    }
  }

  get isNight(): boolean {
    return this.daylight < 0.2;
  }

  /** "Dawn", "Day", "Dusk" or "Night" plus a 24-hour clock, for the HUD. */
  label(): string {
    const h = Math.floor(this.phase * 24);
    const m = Math.floor((this.phase * 24 - h) * 60);
    const part = this.phase < 0.21 || this.phase > 0.8 ? 'Night' : this.phase < 0.32 ? 'Dawn' : this.phase < 0.68 ? 'Day' : 'Dusk';
    return `${part} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /** Apply to the scene's lights, background, fog and night-glowing materials. `dark`: lamps are lit whatever the hour, as under the ground. */
  apply(scene: THREE.Scene, hemi: THREE.HemisphereLight, light: THREE.DirectionalLight, dark = false): void {
    const k = this.daylight;
    hemi.intensity = 0.45 + k * 0.85;
    hemi.color.setRGB(0.42 + k * 0.14, 0.55 + k * 0.16, 0.85 + k * 0.15);
    light.intensity = this.lightIntensity;
    light.color.copy(this.lightColor);
    scene.environmentIntensity = 0.1 + k * 0.14;
    (scene.background as THREE.Color | null)?.copy(NIGHT_SKY).lerp(DAY_SKY, k);
    if (scene.fog instanceof THREE.FogExp2) scene.fog.color.copy(DUSK_FOG).lerp(DAY_FOG, THREE.MathUtils.clamp(this.sunDir.y * 2.5, 0, 1)).lerp(NIGHT_FOG, 1 - k);
    // Glow only needs touching when it changes noticeably.
    const glow = dark ? 1 : Math.round((1 - k) * 40) / 40;
    if (glow !== this.lastGlow) {
      this.lastGlow = glow;
      const s = 0.35 + glow * 0.75;
      for (const g of nightGlows) g.mat.color.copy(g.base).multiplyScalar(s);
      for (const g of nightEmissive) g.mat.emissiveIntensity = g.base * (0.3 + glow * 0.9);
    }
  }
}
