import { age, kindle, MATTER, meet, soak, sow, stuff } from '../things/matter';
import { bit, desire, GOAL_TEXT, GOALS, plan, standingDeeds, WANT, Will, type Deed, type Outlook } from './will';

const ids = (d: Deed[] | null) => d?.map((x) => x.id);
const standing = standingDeeds({ mean: 1, shy: 0 });
const get = (id: string, cost = 2): Deed => ({ id, hold: null, then: id.split(':')[1] as Deed['then'], cost });
const quiet: Outlook = { now: 5000, friend: false, friends: 0, stranger: false, rival: false, pupil: false, teacher: false, hollow: false, fire: false, famine: 0, foe: false, prey: false, fellowship: false, litter: 0, hunger: 0, night: false };

describe('planning', () => {
  it('works out a feast from single deeds, one thing in hand at a time', () => {
    const p = ids(plan(null, 0, WANT.feast, [...standing, get('fell:log'), get('make:torch'), get('forage:basket')]))!;
    expect(p).toEqual(['fell:log', 'lay', 'make:torch', 'light', 'forage:basket', 'cook', 'feast']);
  });
  it('makes use of what is already so, and of what is already held', () => {
    expect(ids(plan('basket', bit('laid', 'fire'), WANT.feast, standing))).toEqual(['cook', 'feast']);
  });
  it('steals only when that is the easier way', () => {
    const deeds = (theft: number) => [...standing, get('steal:gem', theft), get('dig:gem', 6)];
    expect(ids(plan(null, 0, WANT.gift, deeds(2)))![0]).toBe('steal:gem');
    expect(ids(plan(null, 0, WANT.gift, deeds(9)))![0]).toBe('dig:gem');
  });
  it('finds a roundabout way when the straight one is closed', () => {
    const swap: Deed = { id: 'sell:drum', hold: 'drum', then: 'gem', cost: 1 };
    expect(ids(plan(null, 0, WANT.wealth, [...standing, get('make:drum'), swap]))).toEqual(['make:drum', 'sell:drum', 'stash']);
  });
  it('gives up on what cannot be done', () => {
    expect(plan(null, 0, WANT.feast, standing)).toBeNull();
  });
  it('is quick, with everything to choose from and even when there is no way', () => {
    const kinds = ['log', 'stone', 'basket', 'gem', 'torch', 'bucket', 'seed', 'keg', 'drum'];
    const all = kinds.flatMap((k) => ['pick', 'steal', 'make', 'buy'].map((v, i) => get(`${v}:${k}`, 1 + i))).concat(kinds.map((k): Deed => ({ id: `drop:${k}`, hold: k as Deed['hold'], then: null, cost: 0.6 })));
    const t = performance.now();
    for (const g of GOALS) {
      plan(null, 0, WANT[g], [...standing, ...all]);
      plan('drum', 0, WANT[g], [...standing, ...all.filter((d) => !d.id.includes('torch') && !d.id.includes('gem'))]);
    }
    expect(performance.now() - t).toBeLessThan(150);
  });
  it('can reach every goal, given the makings', () => {
    const all = [...standing, ...['log', 'stone', 'basket', 'gem', 'torch', 'bucket', 'seed', 'keg', 'drum'].map((k) => get(`make:${k}`))];
    for (const g of GOALS) {
      expect(GOAL_TEXT[g]).toBeTruthy();
      expect(plan(null, 0, WANT[g], all), g).not.toBeNull();
    }
  });
});

describe('a will', () => {
  it('belongs to the name, whenever it is asked', () => {
    expect(new Will('Mira').traits).toEqual(new Will('Mira').traits);
    expect(new Will('Mira').traits).not.toEqual(new Will('Tobin').traits);
  });
  it('survives being saved, and anything found in a save', () => {
    const a = new Will('Mira');
    a.bond('Tobin', 0.5);
    a.remember('Met Tobin', 0.3, 12);
    a.ambition = { goal: 'gift', who: 'Tobin', until: 99 };
    const b = new Will('x');
    b.become('Mira', JSON.parse(JSON.stringify(a.save())));
    expect(b.likes('Tobin')).toBeCloseTo(0.5);
    expect(b.save()).toEqual(a.save());
    for (const junk of [null, 4, {}, { t: 'x', b: [[1, 2], null].slice(0, 1), m: [{}], a: { goal: 'rule' } }]) expect(() => new Will('y').load(junk as never)).not.toThrow();
  });
  it('keeps the memories and the people that matter', () => {
    const w = new Will('Mira');
    w.remember('Saved by Orrin', 0.9, 1);
    w.bond('Orrin', 0.9);
    for (let i = 0; i < 40; i++) {
      w.remember(`Chat ${i}`, 0.05, 2 + i);
      w.bond(`Passer ${i}`, 0.05);
    }
    expect(w.memories.length).toBe(8);
    expect(w.memories.some((m) => m.text === 'Saved by Orrin')).toBe(true);
    expect(w.friends()).toEqual(['Orrin']);
    expect(w.bonds.size).toBeLessThanOrEqual(14);
  });
  it('wants what suits it', () => {
    const w = new Will('Mira');
    const set = (v: number[]) => w.traits.splice(0, 6, ...v);
    set([0.9, 0.1, 0.2, 0.3, 0.95, 0.2]);
    const rival = { ...quiet, rival: true };
    expect(desire('revenge', w, rival)).toBeGreaterThan(desire('reconcile', w, rival));
    set([0.2, 0.9, 0.4, 0.1, 0.1, 0.5]);
    expect(desire('revenge', w, rival)).toBeLessThan(desire('reconcile', w, rival));
    expect(desire('revenge', w, quiet)).toBe(0);
  });
  it('tires of doing the same again, but not of what it has set its heart on', () => {
    const w = new Will('Mira');
    const fresh = desire('cairn', w, quiet);
    w.done.set('cairn', 4900);
    expect(desire('cairn', w, quiet)).toBeLessThan(fresh * 0.3);
    w.ambition = { goal: 'cairn', until: 9000 };
    expect(desire('cairn', w, quiet)).toBeGreaterThan(1);
  });
});

describe('matter', () => {
  const lit = (k: Parameters<typeof stuff>[0]) => {
    const s = stuff(k);
    kindle(s);
    return s;
  };
  it('burns by what it is made of', () => {
    expect(meet(lit('torch'), stuff('log'))).toBe('lit');
    expect(meet(lit('torch'), stuff('stone'))).toBeNull();
    expect(meet(stuff('log'), stuff('log'))).toBeNull();
  });
  it('cooks food before it burns it', () => {
    const [fire, food] = [lit('log'), stuff('basket')];
    expect(meet(fire, food)).toBe('cooked');
    expect(meet(fire, food)).toBe('lit');
  });
  it('is put out by water, and won’t take fire while wet', () => {
    const log = lit('log');
    expect(meet(stuff('bucket'), log)).toBe('doused');
    expect(kindle(log)).toBe(false);
    age(log, 30);
    expect(kindle(log)).toBe(true);
  });
  it('sets off a keg when its fuse runs out', () => {
    const keg = lit('keg');
    expect(age(keg, 1)).toBeNull();
    expect(age(keg, 2)).toBe('blast');
  });
  it('grows, faster when watered', () => {
    const [dry, wet] = [stuff('seed'), stuff('seed')];
    age(dry, 9999);
    expect(dry.grown).toBe(0);
    sow(dry);
    sow(wet);
    expect(soak(wet)).toBe('watered');
    const time = (s: typeof dry) => {
      let t = 0;
      while (age(s, 1) !== 'grown') t++;
      return t;
    };
    expect(time(wet)).toBeLessThan(time(dry));
    expect(MATTER.seed.grows).toBe('bush');
  });
});
