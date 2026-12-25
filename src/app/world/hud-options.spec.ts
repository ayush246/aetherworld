import { DEFAULTS, mergeOptions } from './hud-options';
import { same } from './same';

describe('HUD options', () => {
  it('survive anything found in storage', () => {
    for (const junk of [null, 3, 'x', [], { size: 'huge', map: 1, kinds: null, readout: 'loud' }]) expect(mergeOptions(junk)).toEqual(DEFAULTS);
  });
  it('keep what is valid and rein in the rest', () => {
    const o = mergeOptions({ map: false, size: 900, lines: 5, kinds: { war: false, nonsense: false } });
    expect(o).toMatchObject({ map: false, size: 140, lines: 5, stats: true });
    expect(o.kinds.war).toBe(false);
    expect(Object.keys(o.kinds)).toEqual(Object.keys(DEFAULTS.kinds));
  });
});

describe('same', () => {
  it('compares by content', () => {
    expect(same({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(same({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(same({ a: undefined }, { b: undefined })).toBe(false);
    expect(same([], {})).toBe(false);
    expect(same(NaN, NaN)).toBe(true);
  });
});
