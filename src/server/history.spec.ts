import { event, universe } from '../testing/universe';
import { History } from './history';

describe('History', () => {
  let h: History;
  beforeEach(() => (h = new History(':memory:')));
  afterEach(() => h.close());

  it('samples once a minute of universe time', () => {
    for (const simTime of [0, 20, 40, 60, 80, 120]) h.record(universe({ simTime }));
    expect(h.samples(0, 100).map((s) => s.t)).toEqual([0, 60, 120]);
  });

  it('thins long stretches but always ends on the newest', () => {
    for (let i = 0; i <= 100; i++) h.record(universe({ simTime: i * 60 }));
    const some = h.samples(0, 10).map((s) => s.t);
    expect(some.length).toBeLessThanOrEqual(10);
    expect(some.at(-1)).toBe(6000);
    expect(h.samples(600, 100)[0].t).toBe(5400);
  });

  it('keeps each event once, and more of them than the save does', () => {
    h.record(universe({ events: [event(2, 'b'), event(1, 'a')] }));
    h.record(universe({ events: [event(3, 'c'), event(2, 'b')] }));
    expect(h.chronicle({ limit: 10 }).events.map((e) => e.text)).toEqual(['c', 'b', 'a']);
  });

  it('finds, filters and pages through events', () => {
    h.record(universe({ events: [event(4, '100% safe'), event(3, '100 ships', 'pirate', 'Sea'), event(2, 'x'), event(2, 'y')] }));
    expect(h.chronicle({ text: '100%', limit: 10 }).total).toBe(1);
    expect(h.chronicle({ kind: 'pirate', realm: 'Sea', limit: 10 }).events[0].text).toBe('100 ships');
    const first = h.chronicle({ limit: 3 });
    const last = first.events.at(-1)!;
    const rest = h.chronicle({ limit: 3, before: last });
    expect(first.total).toBe(4);
    expect([...first.events, ...rest.events].map((e) => e.text).sort()).toEqual(['100 ships', '100% safe', 'x', 'y']);
  });

  it('forgets a future that never came when an older save is put back', () => {
    h.record(universe({ simTime: 1000, events: [event(990, 'later')] }));
    h.record(universe({ simTime: 100, events: [event(90, 'earlier')] }));
    expect(h.samples(0, 10).map((s) => s.t)).toEqual([100]);
    expect(h.chronicle({ limit: 10 }).events.map((e) => e.text)).toEqual(['earlier']);
  });
});
