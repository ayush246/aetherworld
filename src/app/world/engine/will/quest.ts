/** What a person has set out to do, and what each kind of deed costs, takes and looks like. */
import * as THREE from 'three';
import type { Gathering } from './company';
import { type Kind } from '../things/matter';
import type { Person } from '../people/people';
import type { Realm } from '../land/realm';
import { type Res, type ResourceNode } from '../society/resources';
import type { Thing } from '../things/things';
import { type Deed, type GoalId } from './will';

/** Things that belong to a place, such as a cairn or a bonfire: nobody carries them off. */
export const PLACE = '*';

export interface Quest {
  goal: GoalId | 'join';
  who: Person | null;
  /** Another realm it takes them to. */
  where: Realm | null;
  /** Where the rest of it happens. */
  realm: Realm;
  at: THREE.Vector3;
  steps: Deed[];
  i: number;
  facts: number;
  thing: Thing | null;
  node: ResourceNode | null;
  gathering: Gathering | null;
  /** Aimed for the current step, seconds since, and seconds spent at it. */
  aimed: boolean;
  walk: number;
  busy: number;
  tries: number;
  since: number;
}

export interface Choice {
  goal: GoalId;
  who: Person | null;
  where: Realm | null;
}

/** What making a thing takes from the stores, and what the stores keep back for everyone. */
export const COST: Partial<Record<Kind, Partial<Record<Res, number>>>> = {
  log: { wood: 2 }, stone: { stone: 2 }, basket: { food: 2 }, torch: { wood: 1 }, bucket: { wood: 1 }, seed: { food: 1 }, keg: { wood: 2, aether: 3 }, drum: { wood: 3 }, gem: { aether: 4 },
};
export const KEEP: Record<Res, number> = { food: 14, wood: 8, stone: 8, aether: 5 };
/** What a thing adds to the stores. */
export const WORTH: Partial<Record<Kind, [Res, number]>> = { log: ['wood', 2], stone: ['stone', 2], basket: ['food', 3], gem: ['aether', 4], drum: ['wood', 2], keg: ['aether', 3] };

/** Seconds each deed takes once there, and how near is near enough. */
export const PACE: Record<string, [number, number]> = {
  pick: [0.8, 1.3], steal: [1.6, 1.3], make: [5, 0.9], fell: [7, 0.9], dig: [8, 0.9], forage: [5, 0.9], fill: [3, 0.9], buy: [3, 0.9], sell: [3, 0.9], drop: [0.3, 99],
  lay: [1.5, 0.9], light: [1.5, 0.9], cook: [7, 0.9], feast: [2, 0.9], meet: [6, 1.9], give: [2.5, 1.9], sorry: [4, 1.9], hit: [0.8, 10], burn: [1.5, 1.6], teach: [11, 1.9], learn: [11, 1.9],
  sow: [4, 0.9], water: [2, 0.9], stack: [2, 0.9], stack2: [2, 0.9], stack3: [3, 0.9], play: [2, 0.9], set: [2, 0.9], blow: [1, 13], douse: [0.8, 4.5], stash: [3, 1.2], envoy: [6, 0.9], plunder: [6, 0.9],
  found: [5, 0.9], store: [2, 0.9], eat: [5, 99], stay: [0, 99], join: [0, 0.8],
};

export const DOING: Record<string, string> = {
  meet: 'Getting to know {who}', give: 'Giving {who} {it}', sorry: 'Making up with {who}', hit: 'Taking aim at {who}', burn: "Setting fire to {who}'s things", teach: 'Teaching {who}', learn: 'Learning from {who}',
  lay: 'Laying a fire', light: 'Lighting a fire', cook: 'Cooking', feast: 'Serving the feast', sow: 'Sowing', water: 'Watering a garden', stack: 'Building a cairn', stack2: 'Building a cairn', stack3: 'Finishing a cairn', play: 'Tuning a drum',
  set: 'Setting a powder keg', blow: 'Lighting the fuse', douse: 'Fighting the fire', stash: 'Hiding a treasure', envoy: 'Offering peace', plunder: 'Robbing the stores', found: 'Swearing an oath', store: 'Bringing in {it}', eat: 'Eating',
  fell: 'Cutting a log', fill: 'Drawing water', buy: 'Haggling at the market', sell: 'Haggling at the market',
};

/** Deeds done in another realm. */
export const REMOTE = new Set(['envoy', 'plunder']);

/** What friends call them. */
export const first = (p: Person) => p.name.split(' ')[0];

/** Whether they'd be seen and could be spoken to. */
export function about(p: Person, q: Person, range = 130): boolean {
  return q !== p && q.alive && !q.hidden && !q.inTransit && q.realm === p.realm && q.pos.distanceTo(p.pos) < range;
}
