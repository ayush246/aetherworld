/** What people are called, what they do for a living, and what is said of them. */

export const JOBS = ['Data Weaver', 'Courier', 'Archivist', 'Merchant', 'Glitch Hunter', 'Signal Monk', 'Builder', 'Pilgrim', 'Scholar', 'Musician', 'Cartographer', 'Packet Runner', 'Gardener', 'Tinkerer'];
export const TRAITS = [
  'Speaks rarely, strikes precisely.', 'Hums old boot sequences while fighting.', 'Keeps a ledger of every rift closed.',
  'Looking for a worthy rival.', 'Was once swept out to sea and came back changed.', 'Trains before every sunrise cycle.',
  'Collects fragments of deleted worlds.', 'Believes the Hollow can be reasoned with.', 'Never refuses a duel.',
  'Wants to map every road in the world.', 'Hates the silence of the open sea.', 'Writes poetry in machine code.',
];
export const CIT_TRAITS = [
  'Always on the way somewhere.', 'Knows every rumour in the Nexus.', 'Dreams of one day summoning a weapon.',
  'Watches every duel they can find.', 'Moved realms three times this cycle.', 'Keeps a tiny garden of glowing moss.',
  'Afraid of the Hollow, but more afraid of boredom.', 'Trades stories for spare energy.',
];
export const MENTORS: Record<string, string> = {
  elemental: 'Ysolde Ashwind',
  psychic: 'Kael Mirrorsight',
  arcane: 'Orrin Starweave',
  engineer: 'Brannoc Gearheart',
  void: 'Nyx Hollowmere',
  bastion: 'Aldric Dawnward',
  phantom: 'Sereth Thousandface',
  tempo: 'Vex Quicksilver',
  seismic: 'Gorund Deepchord',
  wildcaller: 'Tamsin Fernhowl',
};

/** Trades that make things by calling. */
export const RECIPE_TRADES = new Set(['Builder', 'Tinkerer', 'Gardener', 'Musician', 'Scholar', 'Data Weaver']);
