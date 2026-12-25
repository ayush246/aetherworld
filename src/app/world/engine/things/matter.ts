/**
 * What the loose things of the world are made of. Nothing here says what they are for: a thing is a
 * bundle of properties, and what happens when two things meet follows from those alone. People, the
 * observer, the rain and the Hollow all go through the same rules. Pure: no DOM, no three.js.
 */

export const KINDS = ['log', 'stone', 'basket', 'gem', 'torch', 'bucket', 'seed', 'keg', 'drum', 'bush'] as const;
export type Kind = (typeof KINDS)[number];

export interface Matter {
  /** With its article: "a log". */
  what: string;
  label: string;
  icon: string;
  /** Kilograms, more or less: how far it flies and how hard it lands. */
  mass: number;
  /** Radius and height, metres. */
  r: number;
  h: number;
  /** Seconds it burns for (absent: it doesn't). */
  burns?: number;
  /** Sets fire to what burns, for as long as it burns itself. */
  hot?: boolean;
  /** Puts fires out, and makes things grow. */
  wet?: boolean;
  /** Goes off when fire reaches it: blast radius. */
  blast?: number;
  /** Hunger it takes away. */
  food?: number;
  /** What it is worth, in gems. */
  value: number;
  floats?: boolean;
  /** Becomes this, given time and water. */
  grows?: Kind;
  /** Bears this from time to time. */
  bears?: Kind;
  /** Rooted: can't be picked up or thrown. */
  fixed?: boolean;
  /** Seconds it lies about before it rots or is lost (absent: for good). */
  keeps?: number;
}

export const MATTER: Record<Kind, Matter> = {
  log: { what: 'a log', label: 'Log', icon: 'forest', mass: 12, r: 0.5, h: 0.34, burns: 100, value: 0.2, floats: true },
  stone: { what: 'a stone', label: 'Stone', icon: 'landslide', mass: 9, r: 0.36, h: 0.42, value: 0.1 },
  basket: { what: 'a basket of food', label: 'Food', icon: 'shopping_basket', mass: 4, r: 0.32, h: 0.34, burns: 15, food: 0.8, value: 0.4, floats: true, keeps: 900 },
  gem: { what: 'a gem', label: 'Gem', icon: 'diamond', mass: 1, r: 0.18, h: 0.34, value: 1 },
  torch: { what: 'a torch', label: 'Torch', icon: 'local_fire_department', mass: 1, r: 0.14, h: 0.7, burns: 150, hot: true, value: 0.2 },
  bucket: { what: 'a bucket of water', label: 'Water', icon: 'water_drop', mass: 7, r: 0.26, h: 0.42, wet: true, value: 0.1, keeps: 600 },
  seed: { what: 'a pouch of seed', label: 'Seed', icon: 'psychiatry', mass: 0.5, r: 0.16, h: 0.2, value: 0.2, grows: 'bush', keeps: 500 },
  keg: { what: 'a powder keg', label: 'Powder keg', icon: 'bomb', mass: 14, r: 0.36, h: 0.72, burns: 2.5, blast: 7, value: 0.7, floats: true },
  drum: { what: 'a drum', label: 'Drum', icon: 'music_note', mass: 5, r: 0.34, h: 0.5, burns: 40, value: 0.6, floats: true },
  bush: { what: 'a berry bush', label: 'Berry bush', icon: 'grass', mass: 40, r: 0.7, h: 0.9, burns: 25, value: 0.5, bears: 'basket', fixed: true },
};

/** The state of a thing that the rules look at and change. */
export interface Stuff {
  kind: Kind;
  /** Seconds it has left to burn (0: not alight). */
  fire: number;
  /** Food that has been over a fire. */
  cooked: boolean;
  /** Seeds: 0 in the pouch, then sown … 1 grown. Bushes: 0 picked … 1 ripe. */
  grown: number;
  /** Soaked: seconds before it will take fire again. */
  damp: number;
}

export const stuff = (kind: Kind): Stuff => ({ kind, fire: 0, cooked: false, grown: 0, damp: 0 });

export function kindle(s: Stuff): boolean {
  const { burns } = MATTER[s.kind];
  if (!burns || s.fire > 0 || s.damp > 0) return false;
  s.fire = burns;
  return true;
}

export function soak(s: Stuff): 'doused' | 'watered' | null {
  const m = MATTER[s.kind];
  s.damp = Math.max(s.damp, 20);
  if (s.fire > 0) {
    s.fire = 0;
    return 'doused';
  }
  if (m.grows || m.bears) {
    s.grown = Math.min(1, s.grown + 0.35);
    return 'watered';
  }
  return null;
}

/** Into the ground with it. */
export function sow(s: Stuff): void {
  if (MATTER[s.kind].grows) s.grown = Math.max(s.grown, 0.01);
}

export type Reaction = 'lit' | 'doused' | 'watered' | 'cooked' | null;

/** `a` comes to `b`, touching it or close by. Says what became of `b`. */
export function meet(a: Stuff, b: Stuff): Reaction {
  if (MATTER[a.kind].wet) return soak(b);
  if (a.fire <= 0) return null;
  // Food warms beside a fire before it catches.
  if (MATTER[b.kind].food && !b.cooked) {
    b.cooked = true;
    return 'cooked';
  }
  return kindle(b) ? 'lit' : null;
}

/** Seconds for a sown seed to grow, and for a bush to bear again, left to itself. */
const GROW = 320;
const BEAR = 260;

export type Turn = 'burnt' | 'blast' | 'grown' | 'ripe' | null;

/** Time passes for one thing. Says if it has become something else. */
export function age(s: Stuff, dt: number, rain = 0): Turn {
  const m = MATTER[s.kind];
  s.damp = rain > 0.3 ? Math.max(s.damp, 5) : Math.max(0, s.damp - dt);
  if (s.fire > 0) {
    // Rain puts out what lies in the open, if not at once.
    s.fire -= dt * (1 + rain * 4);
    if (s.fire > 0) return null;
    s.fire = 0;
    return m.blast ? 'blast' : 'burnt';
  }
  if ((m.bears || (m.grows && s.grown > 0)) && s.grown < 1) {
    s.grown = Math.min(1, s.grown + (dt / (m.grows ? GROW : BEAR)) * (1 + rain));
    if (s.grown >= 1) return m.grows ? 'grown' : 'ripe';
  }
  return null;
}
