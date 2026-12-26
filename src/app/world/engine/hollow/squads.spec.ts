import { chooseSquad, MIGHT, muster, OUTLAWS, outlaws, SQUADS } from './squads';

describe('squads', () => {
  const sum = (l: readonly (keyof typeof MIGHT)[]) => l.reduce((a, k) => a + MIGHT[k], 0);

  it('only sends what the world is ready for', () => {
    for (let i = 0; i < 60; i++) {
      expect(chooseSquad(0, () => i / 60).id).toBe('swarm');
      expect(chooseSquad(5, () => i / 60).id).not.toBe('court');
    }
    expect(new Set(Array.from({ length: 200 }, (_, i) => chooseSquad(20, () => i / 200).id)).size).toBe(SQUADS.length);
  });

  it('fills up to its might, and always brings what makes it that squad', () => {
    for (const s of SQUADS) {
      for (const might of [1, 6, 14, 28]) {
        const m = muster(s, might);
        expect(m[0]).toBe(s.core[0]);
        expect(m.length).toBeLessThanOrEqual(20);
        if (m.length > 1) expect(sum(m)).toBeLessThanOrEqual(might * 1.15);
      }
    }
  });

  it('keeps outlaws and Hollow apart', () => {
    expect(outlaws(18).every((k) => OUTLAWS.has(k))).toBe(true);
    expect(SQUADS.flatMap((s) => muster(s, 20)).some((k) => OUTLAWS.has(k))).toBe(false);
  });
});
