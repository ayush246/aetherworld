import { Ecology, faunaOf, SPECIES, SPECIES_IDS, type SpeciesId } from './ecology';

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const none = Object.fromEntries(SPECIES_IDS.map((id) => [id, 0])) as Record<SpeciesId, number>;
const realm = (counts?: Partial<Record<SpeciesId, number>>, seed = 1) =>
  new Ecology({ x: 0, z: 0, radius: 100, fertility: 1, pushOut: () => undefined }, rng(seed), counts);
function run(e: Ecology, seconds: number, each: () => void = () => undefined) {
  for (let t = 0; t < seconds; t += 0.1) {
    e.update(0.1);
    each();
    e.news.length = 0;
  }
}

describe('ecology', () => {
  it('has hunters living off grazers', () => {
    const e = realm();
    let kills = 0;
    run(e, 900, () => (kills += e.news.filter((n) => n.kind === 'kill').length));
    expect(kills).toBeGreaterThan(3);
    const c = e.counts();
    expect(c.rabbit + c.deer).toBeGreaterThan(0);
    expect(c.wolf + c.fox + c.bear).toBeGreaterThan(0);
  });

  it('lets grazers multiply where nothing hunts them, and eat the pasture down', () => {
    const e = realm({ ...none, deer: 6 });
    // The same land with nobody on it (deer would find it after a while).
    const wild = realm(none);
    run(e, 149);
    run(wild, 149);
    expect(e.pasture).toBeLessThan(wild.pasture - 0.02);
    run(e, 750);
    expect(e.count('deer')).toBeGreaterThan(6);
  });

  it('starves hunters that have no prey', () => {
    const e = realm({ ...none, wolf: 6 });
    // Prey wanders back in after a while, so look before then.
    run(e, 149);
    expect(e.tally.starved).toBeGreaterThan(1);
    expect(e.count('wolf')).toBeLessThan(6);
  });

  it('has a web of the same shape in every realm, with animals of its own', () => {
    for (const place of ['abyss', 'aerie', 'under']) {
      const fauna = faunaOf(place);
      expect(fauna.map((id) => SPECIES[id].role)).toEqual(faunaOf('wild'));
      for (const id of fauna) for (const p of SPECIES[id].prey) expect(fauna).toContain(p);
      const e = new Ecology({ x: 0, z: 0, radius: 100, fertility: 0.8, fauna, pushOut: () => undefined }, rng(3));
      run(e, 600);
      expect(new Set(e.animals.map((a) => a.sp.id)).size).toBeGreaterThan(3);
      expect(e.animals.every((a) => fauna.includes(a.sp.id))).toBe(true);
    }
  });

  it('keeps every animal inside its realm', () => {
    const e = realm();
    run(e, 300);
    for (const a of e.animals) expect(Math.hypot(a.x, a.z)).toBeLessThan(103);
  });
});
