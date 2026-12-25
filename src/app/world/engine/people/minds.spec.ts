import { LESSON_SPARS } from '../../../../shared/stats';
import { HABITS, learn, Minds, SIGMA, variation, type MemberRecord, type Pupil } from './minds';

const infos = (...ids: string[]) => ids.map((id) => ({ id, name: id.toUpperCase(), css: '#fff', powers: ['w', 'x', 'y', 'z'] }));
const pupils = (n: number) => Array.from({ length: n }, (): Pupil => ({ habits: null }));
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + v * b[i], 0);

describe('minds', () => {
  it('has partners try opposite things, the same every time', () => {
    const a = variation(1234, false);
    expect(a).toEqual(variation(1234, false));
    expect(dot(a, a)).toBeGreaterThan(0);
    variation(1234, true).forEach((v, i) => expect(v).toBeCloseTo(-a[i]));
  });

  it('moves the shared habits toward what the better partner tried', () => {
    const member = (seed: number, score: number): MemberRecord => ({ seed, score, spars: 10, wins: 0 });
    const next = learn(new Float32Array(HABITS), [member(11, 8), member(11, 2)]);
    expect(dot(next, variation(11, false))).toBeGreaterThan(0);
    expect(learn(new Float32Array(HABITS), [member(11, 5), member(11, 5)])).toEqual(new Float32Array(HABITS));
  });

  it('finds a better habit from as many spars as a few days of life bring', () => {
    // Pretend it pays to circle more and to use the first power less.
    const good = (h: Float32Array) => 0.04 * h[5] - 0.04 * h[0];
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    let habits = new Float32Array(HABITS);
    for (let lesson = 0; lesson < 40; lesson++) {
      const members: MemberRecord[] = Array.from({ length: 8 }, (_, i) => ({ seed: 1 + 97 * lesson + (i >> 1), score: 0, spars: 5, wins: 0 }));
      members.forEach((m, i) => {
        const mine = variation(m.seed, i % 2 === 1).map((v, q) => habits[q] + SIGMA * v);
        for (let k = 0; k < m.spars; k++) m.score += rnd() < 0.5 + good(mine) - good(habits) ? 0.8 : 0.2;
      });
      habits = Float32Array.from(learn(habits, members));
    }
    expect(good(habits)).toBeGreaterThan(0.08);
  });

  it('gives each wielder their own habits and holds a lesson after enough spars', () => {
    const [a, b] = [pupils(4), pupils(4)];
    const minds = new Minds(5, infos('a', 'b'), [a, b]);
    variation(minds.save().schools!['a'].members[0][0], false).forEach((v, i) => expect(a[0].habits![i]).toBeCloseTo(SIGMA * v, 5));
    const taught: string[] = [];
    minds.onLesson = (id) => taught.push(id);
    for (let i = 0; i < LESSON_SPARS; i++) minds.spar(a[i % 4], b[i % 4], 0.5);
    expect(taught).toEqual(['a', 'b']);
    expect(() => minds.spar({ habits: null }, a[0], 0)).not.toThrow();
  });

  it('evens out a discipline that keeps winning, within bounds', () => {
    const [a, b] = [pupils(2), pupils(2)];
    const minds = new Minds(5, infos('a', 'b'), [a, b], { a: 1.04 });
    expect(minds.edge('a')).toBe(1.04);
    for (let i = 0; i < 50; i++) minds.spar(a[0], b[0], 1);
    expect(minds.edge('a')).toBeLessThan(1);
    expect(minds.edge('b')).toBeGreaterThan(1.05);
    for (let i = 0; i < 2000; i++) minds.spar(a[0], b[0], 1);
    expect(minds.edge('a')).toBeGreaterThan(0.8);
    expect(minds.edge('b')).toBeLessThan(1.25);
  });

  it('comes back from a save, but newly trained networks start without habits', () => {
    const minds = new Minds(5, infos('a'), [pupils(4)]);
    minds.lessons = 7;
    const saved = JSON.parse(JSON.stringify(minds.save()));
    saved.schools.a.habits[1] = 0.75;
    saved.schools.a.edge = 0.95;
    const again = new Minds(5, infos('a'), [pupils(4)]);
    again.load(saved);
    expect(again.save()).toEqual(saved);
    const newer = new Minds(6, infos('a'), [pupils(4)]);
    newer.load(saved);
    expect(newer.save().schools!['a'].habits).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(newer.edge('a')).toBe(0.95);
    expect(newer.lessons).toBe(7);
  });

  it('accepts saves from before habits, and damaged ones', () => {
    const minds = new Minds(5, infos('a'), [pupils(2)]);
    minds.load({ from: 5, lessons: 393, brains: { a: [1, 2] } } as never);
    expect(minds.lessons).toBe(393);
    minds.load({ from: 9, lessons: 'x', schools: { a: { habits: [NaN, 99, 0, 0, 0, 0, 0], edge: 40, members: [[1], 2] } } } as never);
    const s = minds.save().schools!['a'];
    expect(s.habits.slice(0, 2)).toEqual([0, 4]);
    expect(s.edge).toBeLessThan(1.2);
  });
});
