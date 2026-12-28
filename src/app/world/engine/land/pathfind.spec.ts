import { Obstacles } from './obstacles';
import { findRoute, type Waypoint, Reach } from './pathfind';

const R = 0.4;
const inside = (x: number, z: number) => Math.hypot(x, z) < 60;

/** Walk the route in small steps and report whether it ever touches a solid. */
function touches(o: Obstacles, from: Waypoint, points: Waypoint[]): boolean {
  let a = from;
  for (const b of points) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2);
    for (let i = 1; i <= n; i++) if (o.blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, R - 0.1)) return true;
    a = b;
  }
  return false;
}

describe('findRoute', () => {
  it('goes straight when nothing is in the way', () => {
    expect(findRoute(new Obstacles(), { x: 0, z: 0 }, { x: 10, z: 4 }, R, inside)).toEqual({ points: [{ x: 10, z: 4 }], short: false });
  });

  it('gets out of a dead end that steering alone cannot', () => {
    const o = new Obstacles();
    // A pocket open to the west, with the goal behind its back wall.
    for (let z = -8; z <= 8; z++) o.add(5, z, 0.8);
    for (let x = -4; x <= 5; x++) for (const z of [-8, 8]) o.add(x, z, 0.8);
    const from = { x: 0, z: 0 };
    const route = findRoute(o, from, { x: 12, z: 0 }, R, inside)!;
    expect(route.short).toBe(false);
    expect(route.points.at(-1)).toEqual({ x: 12, z: 0 });
    expect(touches(o, from, route.points)).toBe(false);
  });

  it('gets all the way to an open goal close beside a wall', () => {
    const o = new Obstacles();
    // The goal is on open ground, but the grid's nearest point to it is in the wall behind.
    for (let z = -6; z <= 6; z += 0.5) o.add(10.6, z, 0.4);
    o.add(5, 0, 1.5);
    const from = { x: 0, z: 0 };
    const goal = { x: 9.76, z: 0 };
    expect(o.blocked(goal.x, goal.z, R)).toBe(false);
    for (const closely of [false, true]) {
      const route = findRoute(o, from, goal, R, inside, closely)!;
      expect(route.short).toBe(false);
      expect(route.points.at(-1)).toEqual(goal);
      expect(touches(o, from, route.points)).toBe(false);
    }
  });

  it('does not lead through a thin post between two squares of the grid', () => {
    const o = new Obstacles();
    // A row of posts half-way between two rows of the grid, with one gap far to the side.
    for (let z = -20; z <= 20; z += 0.5) if (z < 12 || z > 14) o.add(3.75, z, 0.1);
    const from = { x: 0, z: 0 };
    const route = findRoute(o, from, { x: 9, z: 0 }, R, inside)!;
    expect(route.short).toBe(false);
    expect(touches(o, from, route.points)).toBe(false);
  });

  it('stops beside a goal that is inside something solid', () => {
    const o = new Obstacles();
    o.add(20, 0, 3);
    const route = findRoute(o, { x: 0, z: 0 }, { x: 20, z: 0 }, R, inside)!;
    expect(route.short).toBe(true);
    const end = route.points.at(-1)!;
    expect(Math.hypot(end.x - 20, end.z)).toBeLessThan(6);
    expect(o.blocked(end.x, end.z, R)).toBe(false);
  });
});

describe('reach', () => {
  // A ring of posts with no way through, off to one side of open ground.
  const o = new Obstacles();
  for (let i = 0; i < 16; i++) o.add(20 + Math.cos((i / 8) * Math.PI) * 6, Math.sin((i / 8) * Math.PI) * 6, 1.4);
  const reach = new Reach(o, 0, 0, 50, 0.45);

  it('tells open ground from a walled-in pocket', () => {
    expect(reach.has(0, 0)).toBe(true);
    expect(reach.has(-30, 12)).toBe(true);
    expect(reach.has(20, 0)).toBe(false);
    expect(reach.has(200, 0)).toBe(false);
  });

  it('does not take a gap too narrow to pass for a way in', () => {
    // A fence of thin posts a metre apart: grid cells on both sides are open, but nobody fits between.
    const fence = new Obstacles();
    for (let i = -7; i <= 7; i++) for (const s of [-1, 1]) {
      fence.add(i, s * 6.75, 0.2);
      fence.add(s * 6.75, i, 0.2);
    }
    const land = new Reach(fence, 0, 0, 50, 0.45);
    expect(land.has(0, 0)).toBe(false);
    expect(land.has(20, 0)).toBe(true);
  });

  it('finds the nearest way out', () => {
    const p = reach.nearest(20, 0)!;
    expect(reach.has(p.x, p.z)).toBe(true);
    expect(o.blocked(p.x, p.z, 0.45)).toBe(false);
    expect(Math.hypot(p.x - 20, p.z)).toBeLessThan(12);
    expect(reach.nearest(20, 0, 3)).toBeNull();
  });
});
