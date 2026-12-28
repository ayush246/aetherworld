/**
 * Where the camera is: in the open air, under the sea, in the ground, or up among the clouds. Each
 * has a light and a mist of its own, and most of the world cannot be seen from the others, so it is
 * left out of the picture.
 */
import * as THREE from 'three';
import type { Place, Realm } from '../land/realm';
import { SEA_LEVEL } from '../land/place';
import type { Simulation } from '../sim';

/** How far from the middle of a realm under the sea or the ground it can still be made out. */
const REACH = 430;
const GROUND_LIGHT = new THREE.Color(0x1a1428);

interface Air {
  fog: THREE.Color;
  /** Mist at night and by day (per metre). */
  thick: readonly [number, number];
  sky: THREE.Color;
  ground: THREE.Color;
  /** How much of the day gets there, and how bright it is without. */
  day: number;
  least: number;
}

const AIR: Record<'sea' | 'cave', Air> = {
  sea: { fog: new THREE.Color(0x0a4a58), thick: [0.0085, 0.0068], sky: new THREE.Color(0x7ad8e0), ground: new THREE.Color(0x1c4a4a), day: 0.8, least: 0.28 },
  cave: { fog: new THREE.Color(0x1c3c46), thick: [0.0058, 0.0058], sky: new THREE.Color(0x8ae8c8), ground: new THREE.Color(0x8a74b4), day: 0, least: 0.62 },
};
const CRYSTAL = new THREE.Color(0xb8ffdc);
const THROUGH_WATER = new THREE.Color(0x9af0e8);

export class Surroundings {
  /** The realm the camera is under the sea or the ground in, if any. */
  within: Realm | null = null;
  /** Which way the light comes from (straight down from the roof, under the ground). */
  readonly light = new THREE.Vector3();
  private readonly deep: Realm[];

  constructor(private readonly sim: Simulation, private readonly scene: THREE.Scene, private readonly hemi: THREE.HemisphereLight, private readonly star: THREE.DirectionalLight, private readonly sky: THREE.Object3D) {
    this.deep = sim.realms.filter((r) => r.def.place === 'sea' || r.def.place === 'cave');
  }

  get place(): Place | null {
    return this.within?.def.place ?? null;
  }

  /** Whether there is daylight where the camera is, 0…1. */
  get daylight(): number {
    const a = this.place && AIR[this.place as 'sea' | 'cave'];
    return a ? a.least + a.day * this.sim.day.daylight : this.sim.day.daylight;
  }

  /** Find out where the camera is, and leave out what can't be seen from there. Before anything is drawn. */
  look(camera: THREE.Camera, land: THREE.Object3D | null): void {
    const { x, y, z } = camera.position;
    let here: Realm | null = null;
    if (y < SEA_LEVEL - 0.2) {
      let near = REACH;
      for (const r of this.deep) {
        const d = Math.hypot(r.center.x - x, r.center.z - z);
        if (d < near) {
          near = d;
          here = r;
        }
      }
    }
    this.within = here;
    for (const r of this.sim.realms) {
      const deep = r.def.place === 'sea' || r.def.place === 'cave';
      r.away = here ? r !== here : deep;
      if (r.outworks) r.outworks.visible = !here;
    }
    this.sky.visible = !here;
    if (land) land.visible = !here;
  }

  /** The light and mist of the place, after those of the hour and the weather have been set. */
  apply(): void {
    const { scene, hemi, star, sim } = this;
    this.light.copy(sim.day.lightDir);
    const air = this.within && AIR[this.within.def.place as 'sea' | 'cave'];
    if (!air) {
      hemi.groundColor.copy(GROUND_LIGHT);
      return;
    }
    const k = air.least + air.day * sim.day.daylight;
    const fog = scene.fog as THREE.FogExp2;
    fog.color.copy(air.fog).multiplyScalar(k);
    fog.density = air.thick[0] + (air.thick[1] - air.thick[0]) * sim.day.daylight;
    (scene.background as THREE.Color).copy(fog.color);
    hemi.color.copy(air.sky);
    hemi.groundColor.copy(air.ground);
    if (this.within!.def.place === 'cave') {
      // The crystal in the roof.
      hemi.intensity = 2.4;
      star.color.copy(CRYSTAL);
      star.intensity = 2;
      this.light.set(0.12, 1, 0.08).normalize();
      scene.environmentIntensity = 0.14;
    } else {
      hemi.intensity = 0.4 + k * 0.85;
      star.color.lerp(THROUGH_WATER, 0.7);
      star.intensity *= 0.62;
      // Water bends the light: however low the sun, it comes down steeply.
      this.light.y = Math.max(0.75, this.light.y);
      this.light.normalize();
      scene.environmentIntensity = 0.1 + k * 0.12;
    }
  }
}
