import * as THREE from 'three';
import type { Simulation } from '../sim';
import { Surroundings } from './surroundings';

const realm = (id: string, place: 'sea' | 'cave' | 'sky' | undefined, x: number, y: number) => ({ def: { id, place }, center: new THREE.Vector3(x, y, 0), away: false, outworks: place === 'cave' ? new THREE.Group() : null });

describe('surroundings', () => {
  const realms = [realm('land', undefined, 0, 10), realm('aerie', 'sky', 900, 400), realm('abyss', 'sea', 2000, -100), realm('under', 'cave', -2000, -260)];
  const sky = new THREE.Object3D();
  const land = new THREE.Object3D();
  const sim = { realms, day: { daylight: 1, lightDir: new THREE.Vector3(0, 1, 0) } } as unknown as Simulation;
  const around = new Surroundings(sim, new THREE.Scene(), new THREE.HemisphereLight(), new THREE.DirectionalLight(), sky);
  const camera = new THREE.PerspectiveCamera();
  const away = () => realms.filter((r) => r.away).map((r) => r.def.id);
  const lookFrom = (x: number, y: number) => {
    camera.position.set(x, y, 0);
    around.look(camera, land);
  };

  it('shows the open world, but not what is under it, from the air', () => {
    lookFrom(0, 50);
    expect(around.place).toBeNull();
    expect(away()).toEqual(['abyss', 'under']);
    expect([sky.visible, land.visible, realms[3].outworks!.visible]).toEqual([true, true, true]);
    lookFrom(2000, 30);
    expect(around.place).toBeNull();
  });

  it('shows nothing but the realm itself under the sea and the ground', () => {
    lookFrom(2000, -80);
    expect(around.place).toBe('sea');
    expect(away()).toEqual(['land', 'aerie', 'under']);
    expect(land.visible).toBe(false);
    lookFrom(-1950, -240);
    expect(around.place).toBe('cave');
    expect(away()).toEqual(['land', 'aerie', 'abyss']);
    expect(around.daylight).toBeGreaterThan(0.3);
  });
});
