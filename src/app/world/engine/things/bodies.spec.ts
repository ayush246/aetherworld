import * as THREE from 'three';
import { Obstacles } from '../land/obstacles';
import { Bodies } from './bodies';
import { Thing } from './things';

describe('Bodies', () => {
  async function world(height: (x: number, z: number) => number = () => 0) {
    const solids = new Obstacles();
    const bodies = new Bodies({ height, solids: () => solids }, 18);
    await bodies.prepare();
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) bodies.update(1 / 60);
    };
    const put = (kind: Thing['kind'], x: number, y: number, z: number, vel: [number, number, number] = [0, 0, 0]) => {
      const t = new Thing(kind, new THREE.Vector3(x, y, z));
      t.yaw = 0;
      t.vel.set(...vel);
      bodies.take(t);
      return t;
    };
    return { bodies, solids, run, put };
  }

  it('lets things fall, come to rest on the ground and stay there', async () => {
    const { run, put, bodies } = await world(() => 5);
    const keg = put('keg', 1, 7, 1);
    run(6);
    expect(keg.resting).toBe(true);
    expect(keg.pos.y).toBeCloseTo(5, 1);
    expect(bodies.count.awake).toBe(0);
  });

  it('stacks one thing on another', async () => {
    const { run, put } = await world();
    const low = put('drum', 0, 0.02, 0);
    const high = put('drum', 0, 0.7, 0);
    run(5);
    expect(high.pos.y - low.pos.y).toBeGreaterThan(0.4);
    expect(high.pos.y - low.pos.y).toBeLessThan(0.5);
  });

  it('stops things at walls and on steps', async () => {
    const { solids, run, put } = await world((x) => (x < -3 ? 1 : 0));
    solids.add(5, 0, 1);
    const wall = put('stone', 0, 1, 0, [9, 2, 0]);
    const step = put('stone', 0, 0.3, 3, [-9, 0, 0]);
    run(8);
    expect(wall.pos.x).toBeLessThan(4.2);
    expect(step.pos.x).toBeGreaterThan(-3.6);
    expect(step.pos.y).toBeLessThan(0.3);
  });

  it('rolls a barrel lying on its side down a slope, and lets go of what is taken away', async () => {
    const { bodies, run, put } = await world((x) => -x * 0.25);
    const keg = new Thing('keg', new THREE.Vector3(0, 0.1, 0));
    keg.rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    bodies.take(keg);
    run(3);
    expect(keg.pos.x).toBeGreaterThan(1.5);
    const other = put('gem', 0, 1, 0);
    bodies.forget(keg);
    bodies.forget(other);
    expect(bodies.count.bodies).toBe(0);
  });

  it('reports hard knocks', async () => {
    const { bodies, run, put } = await world();
    const hits: number[] = [];
    bodies.onKnock = (_, hard) => hits.push(hard);
    put('stone', 0, 4, 0);
    run(2);
    expect(Math.max(...hits)).toBeGreaterThan(8);
  });
});
