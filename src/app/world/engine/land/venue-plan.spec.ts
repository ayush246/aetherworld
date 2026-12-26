import { type Country, HAS, planVenues, VENUES, type VenueSite } from './venue-plan';

const country = (id: string, over: Partial<Country> = {}): Country => ({
  def: { id, seed: 100 }, center: { x: 500, y: 20, z: -300 }, radius: 112, walkRadius: 106, training: { x: 540, z: -300 },
  gates: [{ pos: { x: 500, z: -196 } }], sites: [{ kind: 'village', x: 450, z: -330, r: 24 }], ...over,
});
const hills = (x: number, z: number) => 20 + Math.sin(x * 0.05) * 4 + Math.cos(z * 0.04) * 3;
const asSaved = (v: VenueSite): [VenueSite['kind'], number, number, number] => [v.kind, v.x, v.z, v.yaw];

describe('planVenues', () => {
  it('gives every realm at least three venues, each with a name of its own', () => {
    const names = Object.values(HAS).flatMap((list) => list.map(([, name]) => name));
    expect(new Set(names).size).toBe(names.length);
    for (const list of Object.values(HAS)) expect(list.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps venues apart, inside the realm and off the training ground', () => {
    const me = country('forge');
    const out = planVenues(me, [], hills);
    expect(out.map((v) => v.kind).sort()).toEqual(HAS['forge'].map(([k]) => k).sort());
    out.forEach((v, i) => {
      expect(Math.hypot(v.x - 500, v.z + 300) + v.r).toBeLessThan(me.walkRadius);
      expect(Math.hypot(v.x - 540, v.z + 300)).toBeGreaterThan(14 + v.r);
      for (const w of out.slice(i + 1)) expect(Math.hypot(v.x - w.x, v.z - w.z)).toBeGreaterThan(v.r + w.r);
    });
  });

  it('plans the same again, and leaves saved venues where they stood', () => {
    const me = country('forge');
    const first = planVenues(me, [], hills);
    expect(planVenues(me, [], hills)).toEqual(first);
    // What has been built since does not move them.
    const keep = first.map((v) => ({ x: v.x, z: v.z, r: 6 }));
    expect(planVenues(me, keep, hills, first.map(asSaved)).map(asSaved)).toEqual(first.map(asSaved));
  });

  it('keeps new venues clear of what people have built', () => {
    const me = country('forge');
    const built = planVenues(me, [], hills).map((v) => ({ x: v.x, z: v.z, r: 4 }));
    for (const v of planVenues(me, built, hills)) for (const k of built) expect(Math.hypot(v.x - k.x, v.z - k.z)).toBeGreaterThan(VENUES[v.kind].r);
  });

  it('shrugs off a broken save', () => {
    const me = country('forge');
    const broken = [['arena', NaN, 3, 0], null, ['market', 9999, 9999, 0]] as unknown as [VenueSite['kind'], number, number, number][];
    expect(planVenues(me, [], hills, broken)).toHaveLength(HAS['forge'].length);
  });
});
