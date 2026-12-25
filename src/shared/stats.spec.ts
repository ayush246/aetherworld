import { universe } from '../testing/universe';
import { peopleOf, sampleOf, summaryOf } from './stats';

describe('statistics', () => {
  it('sample a universe', () => {
    const s = sampleOf(universe());
    expect(s).toMatchObject({ t: 1000, wielders: 2, citizens: 1, purged: 40, rifts: 3, spars: 5, wars: 0, hoard: 0 });
    expect(s.pop).toEqual({ arcane: 2, nexus: 1 });
    expect(s.stores['arcane']).toEqual([10, 5, 2, 1]);
  });

  it('follow who holds what', () => {
    const save = universe({ society: { factions: { held: { arcane: 'cinder' }, fronts: [{ a: 'cinder', b: 'veil', war: true, tension: 1 }] } } });
    const { factions, fronts, now } = summaryOf(save);
    expect(now.held['cinder']).toBe(1);
    expect(now.wars).toBe(1);
    expect(factions.find((f) => f.id === 'cinder')!.realms).toEqual([{ id: 'arcane', name: 'Arcane Reach', taken: true, unrest: 0 }]);
    expect(fronts[0]).toMatchObject({ war: true, truce: false });
  });

  it('describe people, wherever they are now', () => {
    const [ann, , cy] = peopleOf(universe());
    expect(ann).toMatchObject({ home: 'Arcane Reach', realm: 'The Nexus', purged: 8 });
    expect(cy.role).toBe('Baker');
  });

  it('show what the fighters have learned', () => {
    const school = { name: 'Arcane', css: '#88f', powers: ['a', 'b', 'c', 'd'], habits: [0.5, 0, 0, 0, 0, 0, 0], lessons: 2, edge: 0.97, won: 30, lost: 50, members: [[5, 2.2, 4, 2], [5, 1, 3, 1]] };
    const save = universe({ minds: { from: 1, lessons: 9, schools: { arcane: school } } } as never);
    expect(summaryOf(save).schools).toMatchObject([{ id: 'arcane', edge: 0.97, sinceLesson: 7, won: 30 }]);
    expect(sampleOf(save).lessons).toBe(9);
    expect(summaryOf(universe({ minds: { from: 1, lessons: 393, brains: {} } } as never)).schools).toEqual([]);
  });

  it('cope with a save from before there were tribes, animals and pirates', () => {
    const old = universe({ society: undefined, wild: undefined, pirates: undefined });
    expect(summaryOf(old).realms[0]).toMatchObject({ stores: [], animals: 0, works: 0, towers: 0 });
  });
});
