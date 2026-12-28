/**
 * The peoples of the universe: humans, elves, half-elves, dwarves, orcs, trolls, demons and the
 * Risen (undead); and the merfolk, skyfolk and deepfolk of the realms beneath the waves, above the
 * clouds and under the ground. Each race has its own build, colouring, names, homelands, a modest stat
 * profile and old friendships and feuds with the others.
 *
 * Pure data and helpers; the looks are built in race-look.ts (procedural) and risen.ts (models).
 */

export type RaceId = 'human' | 'elf' | 'halfelf' | 'dwarf' | 'orc' | 'troll' | 'demon' | 'risen' | 'merfolk' | 'skyfolk' | 'deepfolk';

export interface RaceDef {
  id: RaceId;
  name: string;
  plural: string;
  /** Label colour in the HUD. */
  css: string;
  skins: number[];
  /** Whole-body scale for citizens and for wielders (fighters are kept closer to human size). */
  scale: { citizen: number; wielder: number };
  /** Multipliers on health and on walking/running speed. */
  hp: number;
  speed: number;
  /** Health regained per second, on top of the usual recovery. */
  regen: number;
  /** Fraction of burning damage ignored. */
  burnResist: number;
  /** Active at night instead of sleeping; dormant in daylight. */
  nocturnal: boolean;
  /** Built from a 3D model instead of procedural shapes (citizens only). */
  model: boolean;
  names: { first: string[]; last: string[]; join?: (first: string, last: string) => string };
  traits: string[];
}

const syll = (a: string[], b: string[]) => a.flatMap((x) => b.map((y) => x + y));

export const RACES: Record<RaceId, RaceDef> = {
  human: {
    id: 'human', name: 'Human', plural: 'Humans', css: '#e8d6c0',
    skins: [0xf1c9a5, 0xd9a47c, 0xa8714f, 0x7b4a32, 0x4f2f22, 0xe8d0c0],
    scale: { citizen: 1, wielder: 1 }, hp: 1, speed: 1, regen: 0, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: syll(['Ka', 'Ve', 'Lio', 'Sa', 'Ny', 'Or', 'Tha', 'Ze', 'Ri', 'Mae', 'Cy', 'Do', 'Ea', 'Fen', 'Ira', 'Jo', 'Ky', 'Lu', 'Mo', 'Pe'], ['ra', 'len', 'mir', 'sha', 'ro', 'vin', 'dra', 'nis', 'tal', 'ric', 'wen', 'lyn']),
      last: ['Ashwind', 'Brightcode', 'Coldfire', 'Duskweave', 'Emberlane', 'Farlight', 'Glasswater', 'Hexley', 'Ironvale', 'Kestrel', 'Lumen', 'Oakhart', 'Palecrest', 'Quill', 'Ravenmere', 'Starling', 'Thornbyte', 'Umberfall', 'Wilder', 'Zephyr'],
    },
    traits: ['Adapts to any realm within a cycle.', 'Has a cousin in every city.', 'Restless, curious, and a little reckless.'],
  },
  elf: {
    id: 'elf', name: 'Elf', plural: 'Elves', css: '#bff5d8',
    skins: [0xf6e2cf, 0xeed3bb, 0xdcc0a4, 0xc9a98a, 0xb98f6e],
    scale: { citizen: 1.05, wielder: 1.03 }, hp: 0.94, speed: 1.08, regen: 0, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: syll(['Ae', 'Ela', 'Fae', 'Ili', 'Lae', 'Mira', 'Nae', 'Syl', 'Tha', 'Ari', 'Cae', 'Ylf'], ['ndra', 'rion', 'thil', 'wen', 'lith', 'riel', 'las', 'ssa', 'nor', 'vae']),
      last: ['Moonwhisper', 'Silverleaf', 'Dawnsong', 'Thornglade', 'Mistvale', 'Brightwater', 'Larkspire', 'Sunpetal', 'Willowmere', 'Starbough'],
    },
    traits: ['Remembers the realms before the bridges.', 'Walks so softly the moss forgives them.', 'Thinks a century is a reasonable wait.'],
  },
  halfelf: {
    id: 'halfelf', name: 'Half-elf', plural: 'Half-elves', css: '#d9f0c8',
    skins: [0xf1d2b6, 0xe2bc9b, 0xc89c78, 0xa77a57, 0xeed9c6],
    scale: { citizen: 1.02, wielder: 1.01 }, hp: 0.97, speed: 1.04, regen: 0, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: syll(['Ela', 'Ka', 'Mira', 'Ri', 'Syl', 'Ve', 'Ae', 'Lio', 'Tha', 'Jo'], ['wen', 'ra', 'rion', 'lyn', 'las', 'mir', 'ssa', 'ric']),
      last: ['Halfmoon', 'Twobough', 'Greywillow', 'Ashleaf', 'Farsong', 'Riverhart', 'Duskpetal', 'Fernlight'],
    },
    traits: ['Welcome everywhere and at home nowhere.', 'Speaks every tongue with a slight accent.', 'Bridges quarrels between their two peoples.'],
  },
  dwarf: {
    id: 'dwarf', name: 'Dwarf', plural: 'Dwarves', css: '#ffcf9a',
    skins: [0xe8b996, 0xd49b77, 0xb57a5a, 0x8f5a3e, 0xf0c8a8],
    scale: { citizen: 0.95, wielder: 0.97 }, hp: 1.1, speed: 0.92, regen: 0, burnResist: 0.2, nocturnal: false, model: false,
    names: {
      first: syll(['Bor', 'Thra', 'Kor', 'Dag', 'Hro', 'Mor', 'Brun', 'Tor', 'Grun', 'Ulf', 'Hild', 'Sig'], ['grim', 'dal', 'rek', 'nar', 'mund', 'ok', 'rik', 'gar', 'ni', 'da']),
      last: ['Ironbeard', 'Stonehelm', 'Deepdelve', 'Coppervein', 'Anvilheart', 'Granitefist', 'Ashforge', 'Goldbraid', 'Emberhold'],
    },
    traits: ['Can tell a forge by the sound of its hammer.', 'Keeps a grudge ledger, alphabetised.', 'Trusts stone, iron and very few people.'],
  },
  orc: {
    id: 'orc', name: 'Orc', plural: 'Orcs', css: '#9fdc6a',
    skins: [0x5f8a3c, 0x6f9a48, 0x4e7535, 0x7a8f45, 0x8a9a5b, 0x587a52],
    scale: { citizen: 1.07, wielder: 1.05 }, hp: 1.08, speed: 1, regen: 0, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: syll(['Gro', 'Ur', 'Mak', 'Snag', 'Gor', 'Rag', 'Zug', 'Kra', 'Ugl', 'Bol', 'Sha', 'Mog'], ['nak', 'gash', 'tuk', 'rok', 'dush', 'zag', 'gul', 'bar', 'ra']),
      last: ['Skullsplitter', 'Ironjaw', 'Bloodfang', 'Ashmaw', 'Redhand', 'Stonegut', 'Tuskbreaker', 'Grimtooth'],
    },
    traits: ['Settles arguments loudly and then buys the drinks.', 'Proud of every scar and names them.', 'Fiercely loyal to their warband.'],
  },
  troll: {
    id: 'troll', name: 'Troll', plural: 'Trolls', css: '#9fc4cc',
    skins: [0x6f8a8f, 0x5d7a80, 0x7c8f74, 0x8796a0, 0x6c7d68],
    scale: { citizen: 1.3, wielder: 1.16 }, hp: 1.15, speed: 0.88, regen: 1, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: ['Mog', 'Grok', 'Thul', 'Bru', 'Hag', 'Oog', 'Krag', 'Lum', 'Boulder', 'Mossy', 'Gnarl', 'Hulk'],
      last: ['the Mossback', 'Rockhide', 'the Patient', 'Bridgekeeper', 'Deepwater', 'Old Knuckle', 'Stonesleep', 'Longarm'],
      join: (f, l) => `${f} ${l}`,
    },
    traits: ['Wounds close while you watch.', 'Slow to anger, slower to forget.', 'Once slept through an entire rift.'],
  },
  demon: {
    id: 'demon', name: 'Demon', plural: 'Demons', css: '#ff7a6a',
    skins: [0xa32a2a, 0x7a1f2e, 0x5c1a3a, 0x3a2a3a, 0xb8442a, 0x8a2440],
    scale: { citizen: 1.04, wielder: 1.03 }, hp: 1, speed: 1.04, regen: 0, burnResist: 0.6, nocturnal: false, model: false,
    names: {
      first: syll(['Az', 'Bel', 'Mal', 'Xa', 'Vor', 'Ze', 'Ish', 'Kae', 'Nar', 'Sar'], ['rak', 'zeth', 'thiel', 'mora', 'vex', 'rith', 'zael', 'goth']),
      last: ['Cinderborn', 'Embersworn', 'Hellbrand', 'Duskhorn', 'Brimstone', 'Gloomthorn', 'Ashenveil', 'Pyrewind'],
    },
    traits: ['Fire is an old friend; it rarely burns them.', 'Bound to a bargain nobody remembers making.', 'Smells faintly of brimstone and cinnamon.'],
  },
  risen: {
    id: 'risen', name: 'Risen', plural: 'Risen', css: '#c8d6e6',
    skins: [0xd8d2c4],
    scale: { citizen: 1, wielder: 1 }, hp: 0.8, speed: 0.9, regen: 0, burnResist: 0, nocturnal: true, model: true,
    names: {
      first: ['Old', 'Pale', 'Quiet', 'Hollow', 'Grey', 'Lost', 'Restless', 'Ashen', 'Patient', 'Lonely'],
      last: ['Bones', 'Rattle', 'Marrow', 'Shroud', 'Lantern', 'Crypt-keeper', 'Wanderer', 'Gravesong', 'Lockjaw', 'Tombstep'],
      join: (f, l) => `${f} ${l}`,
    },
    traits: ['Deleted once, and came back anyway.', 'Remembers nothing of its first life but a song.', 'Rises at dusk; sits very still at noon.'],
  },
  merfolk: {
    id: 'merfolk', name: 'Merfolk', plural: 'Merfolk', css: '#7ae8dc',
    skins: [0x5ab0a8, 0x4a8ab0, 0x7ac0a0, 0x6a7ac0, 0x88b8b0],
    scale: { citizen: 1.02, wielder: 1.02 }, hp: 1, speed: 1, regen: 0.3, burnResist: 0.4, nocturnal: false, model: false,
    names: {
      first: syll(['Ne', 'Ma', 'Thal', 'Co', 'Una', 'Ner', 'Oa', 'Sel', 'Lir', 'Mor', 'Pel', 'Isa'], ['rea', 'lis', 'dine', 'ro', 'via', 'mu', 'nna', 'phe', 'tis', 'gan']),
      last: ['Tidecaller', 'Pearlhand', 'Saltsong', 'Undertow', 'Coralborn', 'Deepcurrent', 'Foamwright', 'Kelpstrider', 'Brineheart', 'Silverscale'],
    },
    traits: ['Finds the air up there thin and rather loud.', 'Tells the hour by the turn of the tide.', 'Keeps a pearl for every promise.'],
  },
  skyfolk: {
    id: 'skyfolk', name: 'Skyfolk', plural: 'Skyfolk', css: '#ffd9c2',
    skins: [0xf4dcc8, 0xe0b898, 0xb8866a, 0xd8d0e0, 0x8a6450],
    scale: { citizen: 1.03, wielder: 1.02 }, hp: 0.92, speed: 1.1, regen: 0, burnResist: 0, nocturnal: false, model: false,
    names: {
      first: syll(['Ari', 'Zeph', 'Sky', 'Ala', 'Tir', 'Cir', 'Ory', 'Wren', 'Hal', 'Io', 'Ves', 'Cael'], ['ra', 'iel', 'us', 'wyn', 'ette', 'os', 'ane', 'ith', 'cy']),
      last: ['Cloudstep', 'Featherfall', 'Highperch', 'Windreader', 'Galewing', 'Sunloft', 'Thermal', 'Farseer', 'Skylark', 'Downdraft'],
    },
    traits: ['Has never understood what stairs are for.', 'Reads the weather a day ahead, and says so.', 'Collects feathers, and is asked not to pull them.'],
  },
  deepfolk: {
    id: 'deepfolk', name: 'Deepfolk', plural: 'Deepfolk', css: '#a8f0c8',
    skins: [0x9a90a8, 0x7a8090, 0xb0a498, 0x8a9a88, 0x6a6478],
    scale: { citizen: 0.9, wielder: 0.94 }, hp: 1.06, speed: 0.97, regen: 0, burnResist: 0.1, nocturnal: false, model: false,
    names: {
      first: syll(['Mi', 'Gla', 'Pok', 'Tun', 'Wim', 'Bry', 'Dro', 'Fli', 'Mol', 'Nib', 'Skri', 'Umb'], ['bble', 'min', 'ket', 'nel', 'dle', 'ock', 'ple', 'nt', 'wick']),
      last: ['Lampwick', 'Underhollow', 'Gloamcap', 'Stonewhisper', 'Mossdelver', 'Dripstone', 'Glowthread', 'Farburrow', 'Blindalley', 'Quietpick'],
    },
    traits: ['Hears a footstep three caverns away.', 'Thinks the sky is a very high ceiling, badly kept.', 'Names every mushroom, and apologises before supper.'],
  },
};


export function raceById(id: string | undefined | null): RaceDef | null {
  return id && id in RACES ? RACES[id as RaceId] : null;
}

/** Who lives where: relative weights per realm id (missing realms use NEXUS). */
const NEXUS: Partial<Record<RaceId, number>> = { human: 30, elf: 12, halfelf: 12, dwarf: 12, orc: 12, troll: 5, demon: 7, risen: 8 };
export const HOMELANDS: Record<string, Partial<Record<RaceId, number>>> = {
  nexus: NEXUS,
  ember: { demon: 25, orc: 20, human: 25, dwarf: 15, halfelf: 10, troll: 5 },
  mind: { elf: 25, human: 30, halfelf: 25, demon: 10, dwarf: 5, orc: 5 },
  arcane: { elf: 45, halfelf: 25, human: 25, dwarf: 5 },
  forge: { dwarf: 45, human: 25, orc: 15, halfelf: 10, troll: 5 },
  umbra: { demon: 30, human: 15, risen: 35, orc: 10, elf: 5, troll: 5 },
  citadel: { human: 45, dwarf: 25, halfelf: 15, elf: 10, orc: 5 },
  mirage: { elf: 25, halfelf: 25, human: 25, demon: 15, orc: 10 },
  circuit: { human: 30, halfelf: 25, orc: 20, elf: 15, dwarf: 10 },
  shatter: { dwarf: 35, troll: 25, orc: 20, human: 15, risen: 10 },
  wild: { elf: 30, troll: 20, orc: 20, halfelf: 15, human: 15 },
  abyss: { merfolk: 78, human: 8, elf: 8, demon: 6 },
  aerie: { skyfolk: 78, halfelf: 12, elf: 10 },
  under: { deepfolk: 75, dwarf: 15, troll: 10 },
};

/** A race for someone born in `realmId`. Wielders are never Risen (their bodies are models without power poses). */
export function pickRace(realmId: string, wielder: boolean, rand: () => number = Math.random): RaceDef {
  const table = HOMELANDS[realmId] ?? NEXUS;
  const entries = (Object.entries(table) as [RaceId, number][]).filter(([id]) => !(wielder && RACES[id].model));
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rand() * total;
  for (const [id, w] of entries) if ((r -= w) <= 0) return RACES[id];
  return RACES.human;
}

/** The grandmasters' peoples. */
export const MENTOR_RACES: Record<string, RaceId> = {
  elemental: 'human', psychic: 'halfelf', arcane: 'elf', engineer: 'dwarf', void: 'demon',
  bastion: 'human', phantom: 'elf', tempo: 'halfelf', seismic: 'troll', wildcaller: 'elf',
};

export function raceName(race: RaceDef, rand: () => number = Math.random): string {
  const p = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
  const f = p(race.names.first);
  const l = p(race.names.last);
  return race.names.join ? race.names.join(f, l) : `${f[0].toUpperCase()}${f.slice(1)} ${l}`;
}

// ------------------------------------------------------------------ relations

const key = (a: RaceId, b: RaceId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const FEUDS = new Set([key('orc', 'elf'), key('orc', 'dwarf'), key('demon', 'human'), key('demon', 'elf'), key('troll', 'dwarf'), key('risen', 'elf'), key('demon', 'halfelf'), key('merfolk', 'demon'), key('skyfolk', 'troll'), key('deepfolk', 'orc')]);
const BONDS = new Set([key('elf', 'halfelf'), key('human', 'halfelf'), key('human', 'dwarf'), key('orc', 'troll'), key('demon', 'risen'), key('human', 'elf'), key('merfolk', 'elf'), key('skyfolk', 'halfelf'), key('deepfolk', 'dwarf')]);

/** +1 old friends (or kin), -1 old feud, 0 indifferent. */
export function attitude(a: RaceId, b: RaceId): -1 | 0 | 1 {
  if (a === b) return 1;
  const k = key(a, b);
  return FEUDS.has(k) ? -1 : BONDS.has(k) ? 1 : 0;
}
