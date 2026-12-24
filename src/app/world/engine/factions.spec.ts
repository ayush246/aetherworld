import { factionById, Factions, FACTIONS, nativeFaction } from './factions';

const [cinder, verdant] = [factionById('cinder')!, factionById('verdant')!];
const calm = () => 0.1;
/** Let `seconds` pass in small steps, with every realm as strong as the next. */
function pass(f: Factions, from: number, seconds: number) {
  const news = [];
  for (let t = from; t < from + seconds; t += 5) news.push(...f.tick(t, 5, () => 1, calm));
  return news;
}

describe('factions', () => {
  it('start with two homelands each, and leave the Nexus to nobody', () => {
    const f = new Factions(() => 0.5);
    for (const x of FACTIONS) expect(f.realmsOf(x).sort()).toEqual([...x.homes].sort());
    expect(f.holder('nexus')).toBeNull();
    expect(nativeFaction('nexus')).toBeNull();
  });

  it('come to blows, and in the end make peace', () => {
    const f = new Factions(() => 0.5);
    const news = pass(f, 0, 3600);
    expect(news.some((n) => n.kind === 'war')).toBe(true);
    expect(news.some((n) => n.kind === 'truce')).toBe(true);
  });

  it('lose what they take: an occupied realm grows restless and rises', () => {
    const f = new Factions(() => 0);
    f.capture('arcane', cinder);
    expect(f.holder('arcane')).toBe(cinder);
    expect(f.occupied('arcane')).toBe(true);
    const news = pass(f, 0, 900);
    expect(news.some((n) => n.kind === 'revolt' && n.realm === 'arcane' && n.to === verdant)).toBe(true);
    expect(f.holder('arcane')).toBe(verdant);
  });

  it('share out all power between them, and unwilling subjects count for less', () => {
    const f = new Factions(() => 0);
    f.capture('arcane', cinder);
    const before = f.shares(() => 1).get('cinder')!;
    f.unrest.set('arcane', 0.9);
    const shares = f.shares(() => 1);
    expect(shares.get('cinder')).toBeLessThan(before);
    expect([...shares.values()].reduce((a, b) => a + b)).toBeCloseTo(1);
  });

  it('survive being saved, and shrug off a damaged save', () => {
    const f = new Factions(() => 0.3);
    f.capture('arcane', cinder);
    f.unrest.set('arcane', 0.4);
    f.front(cinder, verdant)!.war = true;
    const g = new Factions(() => 0.9);
    g.load(JSON.parse(JSON.stringify(f.save())));
    expect(g.save()).toEqual(f.save());
    const h = new Factions(() => 0);
    h.load({ held: { arcane: 'nobody' }, fronts: 'x' } as never);
    expect(h.holder('arcane')).toBe(verdant);
  });
});
