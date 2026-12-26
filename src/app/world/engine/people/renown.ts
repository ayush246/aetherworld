/**
 * What fighters fight for: a living, a name, and to come home. What an enemy is worth, how well
 * known somebody is, what weighs most with them just now, and when they have had enough. Pure.
 */
import { clamp } from '../maths';
import type { Trait } from '../will/will';

/** Coins and fame for bringing one down. */
export const BOUNTY = {
  wisp: [1, 1], burster: [1, 1], sentinel: [2, 1], stalker: [2, 2], hexer: [4, 3], bulwark: [5, 3], brute: [9, 8], nest: [14, 14], tyrant: [30, 40],
  cutthroat: [3, 2], marksman: [3, 2], captain: [14, 14],
} as const satisfies Record<string, readonly [number, number]>;

/** The most coins anybody keeps on them. */
export const PURSE = 999;
/** What a healing draught costs, and how many fit on a belt. */
export const DRAUGHT = 4;
export const BELT = 2;
/** Share of health a draught gives back. */
export const MEND = 0.4;

const FAME: readonly [number, string][] = [[900, 'Legendary'], [420, 'Famed'], [180, 'Renowned'], [70, 'Noted'], [20, 'Known'], [0, 'Unknown']];

export const fameOf = (fame: number): string => FAME.find(([least]) => fame >= least)?.[1] ?? 'Unknown';

export type Motive = 'survival' | 'coin' | 'fame' | 'adventure';
export const FOR: Record<Motive, string> = { survival: 'Staying alive', coin: 'Coin', fame: 'Fame', adventure: 'Adventure' };

export interface Lot {
  /** Share of full health, 0…1. */
  health: number;
  hunger: number;
  purse: number;
  fame: number;
  /** Has fallen lately: takes no chances for a while. */
  shaken: boolean;
  is(t: Trait): number;
}

/** What weighs most with somebody now. */
export function motiveOf(p: Lot): Motive {
  if (p.health < 0.45 || p.hunger > 0.75 || p.shaken) return 'survival';
  // An empty purse makes anybody think of money; the greedy never stop.
  const coin = 0.25 + p.is('greedy') * 0.6 + clamp(1 - p.purse / 20) * 0.42;
  // The nearer to a great name, the less another victory adds.
  const fame = 0.2 + p.is('proud') * 0.85 + p.is('bold') * 0.2 - clamp(p.fame / 1500) * 0.4;
  const adventure = 0.2 + p.is('curious') * 0.8 + p.is('playful') * 0.2;
  return coin >= fame && coin >= adventure ? 'coin' : fame >= adventure ? 'fame' : 'adventure';
}

/** Share of health at which a fighter falls back: the cautious early, the bold late, and sooner against odds. */
export const nerve = (bold: number, foes: number, friends: number): number => clamp(0.34 - bold * 0.24 + clamp((foes - friends - 1) * 0.045, 0, 0.18), 0.08, 0.5);

/** What two fighters put up on a spar (0: they fight for the love of it). */
export function stake(a: Lot, b: Lot): number {
  const keen = (p: Lot) => motiveOf(p) === 'coin';
  return keen(a) || keen(b) ? Math.min(8, Math.floor(a.purse / 3), Math.floor(b.purse / 3)) : 0;
}

/** Fame won by beating somebody: more for a greater name than one's own. */
export const glory = (mine: number, theirs: number): number => Math.round(clamp(3 + (theirs - mine) / 40, 1, 15));

/** Better arms, a grade at a time: what each is called, costs, and adds against anything but a sparring partner. */
export const GEAR: readonly { name: string; price: number }[] = [
  { name: 'plain', price: 0 }, { name: 'well-honed', price: 30 }, { name: 'tempered', price: 90 }, { name: 'masterwork', price: 220 },
];
export const EDGE = 0.05;

/** What a fighter would spend money on next, if they can: a draught to stay alive, else better arms. */
export function wants(purse: number, draughts: number, gear: number): 'draught' | 'gear' | null {
  if (draughts < BELT && purse >= DRAUGHT) return 'draught';
  return gear + 1 < GEAR.length && purse >= GEAR[gear + 1].price ? 'gear' : null;
}
