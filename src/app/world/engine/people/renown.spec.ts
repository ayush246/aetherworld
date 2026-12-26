import type { Trait } from '../will/will';
import { BELT, fameOf, GEAR, glory, type Lot, motiveOf, nerve, PURSE, stake, wants } from './renown';

const lot = (o: Partial<Omit<Lot, 'is'>> = {}, traits: Partial<Record<Trait, number>> = {}): Lot => ({ health: 1, hunger: 0, purse: 40, fame: 0, shaken: false, is: (t) => traits[t] ?? 0, ...o });

describe('what fighters fight for', () => {
  it('puts staying alive before everything', () => {
    for (const o of [{ health: 0.3 }, { hunger: 0.9 }, { shaken: true }]) expect(motiveOf(lot(o, { greedy: 1, proud: 1, curious: 1 }))).toBe('survival');
  });

  it('otherwise goes by what somebody is like, and by an empty purse', () => {
    expect(motiveOf(lot({}, { greedy: 1 }))).toBe('coin');
    expect(motiveOf(lot({}, { proud: 1 }))).toBe('fame');
    expect(motiveOf(lot({}, { curious: 1 }))).toBe('adventure');
    expect(motiveOf(lot({ purse: 0 }, { curious: 0.5 }))).toBe('coin');
  });

  it('names fame by degrees', () => {
    expect([0, 19, 20, 180, 5000].map(fameOf)).toEqual(['Unknown', 'Unknown', 'Known', 'Renowned', 'Legendary']);
    expect(glory(0, 400)).toBeGreaterThan(glory(400, 0));
    expect(glory(2000, 0)).toBe(1);
  });

  it('falls back sooner when careful or outnumbered', () => {
    expect(nerve(1, 1, 0)).toBeLessThan(nerve(0, 1, 0));
    expect(nerve(0.5, 6, 0)).toBeGreaterThan(nerve(0.5, 1, 0));
    expect(nerve(0, 99, 0)).toBeLessThanOrEqual(0.5);
  });

  it('stakes only what both can afford, and only when one is after money', () => {
    expect(stake(lot({ purse: 90 }, { greedy: 1 }), lot({ purse: 9 }, { proud: 1 }))).toBe(3);
    expect(stake(lot({}, { proud: 1 }), lot({}, { curious: 1 }))).toBe(0);
    expect(stake(lot({ purse: 0 }), lot())).toBe(0);
  });

  it('buys draughts first, then the next grade of arms, and stops at the best', () => {
    expect(wants(3, 0, 0)).toBeNull();
    expect(wants(50, 0, 0)).toBe('draught');
    expect(wants(50, BELT, 0)).toBe('gear');
    expect(wants(50, BELT, 1)).toBeNull();
    expect(wants(PURSE, BELT, GEAR.length - 1)).toBeNull();
  });
});
