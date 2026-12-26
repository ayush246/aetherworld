/**
 * How enemies come: not as a crowd but as squads, each made up for one way of fighting. Pure.
 */
export type HollowKind = 'wisp' | 'sentinel' | 'brute' | 'nest' | 'stalker' | 'hexer' | 'bulwark' | 'burster' | 'tyrant' | Outlaw;
export type Outlaw = 'cutthroat' | 'marksman' | 'captain';

/** Roughly how much trouble one is, a wisp being 1. */
export const MIGHT: Record<HollowKind, number> = {
  wisp: 1, burster: 1, stalker: 1.6, sentinel: 1.8, hexer: 2.2, bulwark: 3, brute: 6, tyrant: 15, nest: 12, cutthroat: 1.5, marksman: 1.7, captain: 5,
};

export const OUTLAWS: ReadonlySet<HollowKind> = new Set<HollowKind>(['cutthroat', 'marksman', 'captain']);

export interface Squad {
  id: string;
  name: string;
  /** Who comes first, whatever its size. */
  core: HollowKind[];
  /** Who makes up the numbers. */
  rest: [HollowKind, number][];
  /** Rifts that must have opened before it is seen, and how often it comes. */
  from: number;
  weight: number;
}

export const SQUADS: readonly Squad[] = [
  { id: 'swarm', name: 'a swarm', core: ['wisp', 'sentinel'], rest: [['wisp', 5], ['sentinel', 4]], from: 0, weight: 3 },
  { id: 'hunt', name: 'a hunting pack', core: ['stalker', 'stalker', 'stalker'], rest: [['stalker', 4], ['wisp', 3]], from: 1, weight: 3 },
  { id: 'wall', name: 'a shield wall', core: ['bulwark', 'hexer', 'bulwark'], rest: [['sentinel', 5], ['wisp', 2]], from: 2, weight: 2.5 },
  { id: 'coven', name: 'a coven', core: ['hexer', 'sentinel', 'hexer'], rest: [['wisp', 5], ['stalker', 1]], from: 3, weight: 2 },
  { id: 'siege', name: 'a siege band', core: ['brute', 'burster', 'burster'], rest: [['burster', 3], ['sentinel', 4]], from: 2, weight: 3 },
  { id: 'court', name: 'a tyrant and its court', core: ['tyrant', 'hexer'], rest: [['sentinel', 3], ['stalker', 2]], from: 8, weight: 0.6 },
];

export const squad = (id: string): Squad => SQUADS.find((s) => s.id === id)!;

function drawn<T>(list: readonly T[], weight: (t: T) => number, rand: () => number): T {
  let roll = rand() * list.reduce((a, t) => a + weight(t), 0);
  for (const t of list) if ((roll -= weight(t)) < 0) return t;
  return list[list.length - 1];
}

export const chooseSquad = (opened: number, rand: () => number = Math.random): Squad => drawn(SQUADS.filter((s) => opened >= s.from), (s) => s.weight, rand);

/** Fill a squad up to about `might`. Its core always comes, except that a small one stops at what it can bear. */
export function muster(s: Pick<Squad, 'core' | 'rest'>, might: number, rand: () => number = Math.random): HollowKind[] {
  const out: HollowKind[] = [];
  let sum = 0;
  for (const k of s.core) {
    if (out.length && sum + MIGHT[k] > might * 1.15) continue;
    out.push(k);
    sum += MIGHT[k];
  }
  while (out.length < 20) {
    const k = drawn(s.rest, ([, w]) => w, rand)[0];
    if (sum + MIGHT[k] > might) break;
    out.push(k);
    sum += MIGHT[k];
  }
  return out;
}

const OUTLAW_BAND: Pick<Squad, 'core' | 'rest'> = { core: ['captain', 'cutthroat', 'marksman'], rest: [['cutthroat', 3], ['marksman', 2]] };
export const outlaws = (might: number, rand?: () => number): HollowKind[] => muster(OUTLAW_BAND, might, rand);
