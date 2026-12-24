import { N_PARAMS, type Brains } from './brain';
import { learn, Minds, noise, SIGMA, type MemberRecord } from './minds';

/** Only the parts of Brains that Minds uses. */
function fakeBrains(ids: string[], generation = 5) {
  let slots = ids.map(() => new Float32Array(N_PARAMS).fill(0.5));
  return {
    generation,
    getSlot: (i: number) => slots[i],
    setSlots: (s: Float32Array[]) => (slots = s.map((p) => Float32Array.from(p))),
  } as unknown as Brains;
}
const pupils = (n: number) => Array.from({ length: n }, () => ({ brainSlot: -1 }));
const member = (seed: number, wins: number, spars: number): MemberRecord => ({ seed, wins, spars, kills: 0, deaths: 0 });
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + v * b[i], 0);

describe('minds', () => {
  it('draws the same variation for the same seed, roughly standard normal', () => {
    const a = noise(1234);
    expect(a).toEqual(noise(1234));
    const variance = dot(a, a) / a.length;
    expect(variance).toBeGreaterThan(0.75);
    expect(variance).toBeLessThan(1.25);
  });

  it('moves the shared network toward winners and away from losers', () => {
    const base = new Float32Array(N_PARAMS);
    const next = learn(base, base, [member(11, 5, 5), member(222, 3, 5), member(3333, 2, 5), member(44444, 0, 5)]);
    expect(dot(next, noise(11))).toBeGreaterThan(0);
    expect(dot(next, noise(44444))).toBeLessThan(0);
  });

  it('learns nothing when everyone did equally well', () => {
    const base = new Float32Array(N_PARAMS).fill(0.2);
    expect(learn(base, base, [member(1, 1, 2), member(2, 1, 2), member(3, 1, 2), member(4, 1, 2)])).toEqual(base);
  });

  it('gives each wielder their own variation and holds a lesson after enough fights', () => {
    const brains = fakeBrains(['a', 'b']);
    const [a, b] = [pupils(4), pupils(4)];
    const minds = new Minds(brains, ['a', 'b'], [a, b]);
    expect(new Set([...a, ...b].map((p) => p.brainSlot))).toEqual(new Set([2, 3, 4, 5, 6, 7, 8, 9]));
    expect(brains.getSlot(a[0].brainSlot)[0]).toBeCloseTo(0.5 + SIGMA * noise(minds.save().members!['a'][0][0])[0], 5);
    for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) minds.spar(a[i].brainSlot, b[i].brainSlot);
    expect(minds.lessons).toBeGreaterThanOrEqual(2);
    expect(() => minds.spar(0, -1)).not.toThrow();
  });

  it('comes back from a save, but gives way to newer training', () => {
    const minds = new Minds(fakeBrains(['a']), ['a'], [pupils(3)]);
    minds.lessons = 7;
    const saved = JSON.parse(JSON.stringify(minds.save()));
    saved.brains.a[0] = 0.75;
    const again = new Minds(fakeBrains(['a']), ['a'], [pupils(3)]);
    again.load(saved);
    expect(again.save()).toEqual(saved);
    const newer = new Minds(fakeBrains(['a'], 6), ['a'], [pupils(3)]);
    newer.load(saved);
    expect(newer.lessons).toBe(7);
    expect(newer.save().brains['a'][0]).toBe(0.5);
    again.load({ from: 9, lessons: 1, brains: { a: [1, 2] } });
    expect(again.save().brains['a'][0]).toBe(0.75);
  });
});
