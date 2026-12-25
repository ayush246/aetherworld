import type { SavedEvent, UniverseSave } from '../app/world/engine/save';

/** A tiny universe for tests: two realms, a wielder, a grandmaster and a citizen. */
export function universe(over: Partial<UniverseSave> = {}): UniverseSave {
  const person = (name: string, over: object) => ({ name, kind: 'citizen', css: '#fff', home: 'arcane', realm: 'arcane', wins: 0, losses: 0, kills: 0, traveled: 0, bio: '', ...over });
  return {
    version: 1,
    savedAt: Date.now(),
    simTime: 1000,
    riftsOpened: 3,
    defeated: 40,
    realms: [
      { id: 'arcane', name: 'Arcane Reach', css: '#88f' },
      { id: 'nexus', name: 'The Nexus', css: '#fff' },
    ],
    people: [person('Ann', { kind: 'wielder', discName: 'Arcane', wins: 4, kills: 8, realm: 'nexus' }), person('Bo', { kind: 'mentor', discName: 'Arcane', wins: 1 }), person('Cy', { title: 'Baker' })],
    events: [event(990, 'Ann felled a Hollow'), event(980, 'Bo set out')],
    society: { tribes: { arcane: { store: [10.4, 5, 2, 1] } } },
    wild: { arcane: { deer: 6, wolf: 2 } },
    ...over,
  } as unknown as UniverseSave;
}

export const event = (time: number, text: string, kind = 'combat', realm = 'Arcane Reach'): SavedEvent => ({ time, text, kind, color: '#fff', realm }) as unknown as SavedEvent;
