/**
 * What somebody is like, what they remember, whom they care about, and how they get from wanting
 * something to a list of things to do about it. Nobody writes the lists: the planner puts them
 * together from single deeds, each of which only knows what it needs and what it changes.
 * Pure: no DOM, no three.js.
 */
import type { Kind } from '../things/matter';
import { clamp } from '../maths';

const TRAITS = ['bold', 'kind', 'curious', 'greedy', 'proud', 'playful'] as const;
export type Trait = (typeof TRAITS)[number];
const SKILLS = ['craft', 'farming', 'trade', 'stealth', 'throwing', 'lore'] as const;
export type Skill = (typeof SKILLS)[number];

export const GOALS = ['gift', 'feast', 'revenge', 'wealth', 'teach', 'learn', 'garden', 'cairn', 'music', 'blast', 'douse', 'peace', 'plunder', 'found', 'arson', 'befriend', 'reconcile', 'stock', 'eat'] as const;
export type GoalId = (typeof GOALS)[number];

/** What each comes to, for people and for the language model. {who} is the other person, {where} the other realm. */
export const GOAL_TEXT: Record<GoalId, string> = {
  gift: 'Bring {who} a gift',
  feast: 'Cook a feast for everyone',
  revenge: 'Get even with {who}',
  wealth: 'Hide away a treasure',
  teach: 'Teach {who} what they know',
  learn: 'Learn from {who}',
  garden: 'Grow a garden',
  cairn: 'Raise a cairn of stones',
  music: 'Play music on the square',
  blast: 'Blow the Hollow up',
  douse: 'Put out the fire',
  peace: 'Make peace with {where}',
  plunder: 'Rob the stores of {where}',
  found: 'Found a fellowship',
  arson: "Burn {who}'s belongings",
  befriend: 'Get to know {who}',
  reconcile: 'Make up with {who}',
  stock: 'Gather up what lies about for the stores',
  eat: 'Find something to eat',
};

export const goalText = (g: GoalId, who = 'someone', where = 'their neighbours') => GOAL_TEXT[g].replace('{who}', who).replace('{where}', where);


export interface Memory {
  /** Universe time. */
  t: number;
  text: string;
  /** −1 bitter … 1 dear. */
  w: number;
}

export interface Ambition {
  goal: GoalId;
  who?: string;
  /** Realm id. */
  where?: string;
  /** Universe time after which it is forgotten. */
  until: number;
}

export interface SavedWill {
  /** Traits and skills, in hundredths. */
  t: number[];
  k: number[];
  /** Whom they like and dislike, in hundredths. */
  b: [string, number][];
  m: Memory[];
  /** Mood, in hundredths. */
  o: number;
  a?: Ambition;
  /** Their last thought, and how it came. */
  say?: string;
}

const MEMORIES = 8;
const BONDS = 14;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class Will {
  readonly traits: number[];
  readonly skills: number[];
  readonly bonds = new Map<string, number>();
  memories: Memory[] = [];
  /** −1 miserable … 1 delighted. */
  mood = 0.1;
  ambition: Ambition | null = null;
  /** Something they said to themselves (from the language model). */
  thought = '';
  /** When they last did each thing. */
  readonly done = new Map<GoalId, number>();

  /** The same name always has the same character, so people from older saves were always like this. */
  constructor(name: string) {
    let h = hash(name);
    const next = () => {
      h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9;
      return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
    };
    // The middle is common, extremes are rare.
    this.traits = TRAITS.map(() => (next() + next()) / 2);
    this.skills = SKILLS.map(() => next() ** 2 * 0.6);
  }

  /** Turn into the person of that name, as saved. */
  become(name: string, saved?: SavedWill): void {
    const born = new Will(name);
    this.traits.splice(0, TRAITS.length, ...born.traits);
    this.skills.splice(0, SKILLS.length, ...born.skills);
    this.load(saved);
  }

  is(t: Trait): number {
    return this.traits[TRAITS.indexOf(t)];
  }

  can(s: Skill): number {
    return this.skills[SKILLS.indexOf(s)];
  }

  /** Practice makes better, more slowly the better one is. */
  practise(s: Skill, by: number): void {
    const i = SKILLS.indexOf(s);
    this.skills[i] = clamp(this.skills[i] + by * (1 - this.skills[i]));
  }

  /** Life changes people a little. */
  drift(t: Trait, by: number): void {
    const i = TRAITS.indexOf(t);
    this.traits[i] = clamp(this.traits[i] + by, 0.03, 0.97);
  }

  best(): Skill {
    return SKILLS[this.skills.indexOf(Math.max(...this.skills))];
  }

  /** Two words for what they are like. */
  nature(): string {
    const off = this.traits.map((v, i) => ({ v: v - 0.5, i })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const LOW: Record<Trait, string> = { bold: 'cautious', kind: 'cold', curious: 'set in their ways', greedy: 'generous', proud: 'humble', playful: 'solemn' };
    return off.slice(0, 2).map(({ v, i }) => (v > 0 ? TRAITS[i] : LOW[TRAITS[i]])).join(', ');
  }

  likes(name: string): number {
    return this.bonds.get(name) ?? 0;
  }

  bond(name: string, by: number): number {
    const v = clamp(this.likes(name) + by, -1, 1);
    this.bonds.set(name, v);
    if (this.bonds.size > BONDS) {
      // The one who matters least is forgotten.
      let least = name;
      for (const [n, b] of this.bonds) if (n !== name && (least === name || Math.abs(b) < Math.abs(this.bonds.get(least)!))) least = n;
      this.bonds.delete(least);
    }
    return v;
  }

  friends(over = 0.35): string[] {
    return [...this.bonds].filter(([, v]) => v >= over).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  }

  rivals(under = -0.3): string[] {
    return [...this.bonds].filter(([, v]) => v <= under).sort((a, b) => a[1] - b[1]).map(([n]) => n);
  }

  remember(text: string, w: number, t: number): void {
    this.mood = clamp(this.mood + w * 0.3, -1, 1);
    this.memories.unshift({ t: Math.round(t), text, w: Math.round(w * 100) / 100 });
    if (this.memories.length > MEMORIES) {
      // Strong memories outlast small ones; among equals the oldest goes.
      let out = this.memories.length - 1;
      for (let i = out; i > 1; i--) if (Math.abs(this.memories[i].w) < Math.abs(this.memories[out].w)) out = i;
      this.memories.splice(out, 1);
    }
  }

  /** What somebody says of a third person carries some of the way, if they are trusted. */
  hear(from: Will, teller: string, self: string): string | null {
    let about: string | null = null;
    let most = 0.4;
    for (const [n, v] of from.bonds) {
      if (n === self || n === teller) continue;
      if (Math.abs(v - this.likes(n)) > most) {
        most = Math.abs(v - this.likes(n));
        about = n;
      }
    }
    if (about) this.bond(about, (from.likes(about) - this.likes(about)) * 0.2 * clamp(0.4 + this.likes(teller)));
    return about;
  }

  save(): SavedWill {
    const pct = (v: number) => Math.round(v * 100);
    return {
      t: this.traits.map(pct),
      k: this.skills.map(pct),
      b: [...this.bonds].map(([n, v]) => [n, pct(v)]),
      m: this.memories,
      o: pct(this.mood),
      ...(this.ambition && { a: this.ambition }),
      ...(this.thought && { say: this.thought }),
    };
  }

  load(s: SavedWill | undefined): void {
    if (!s || typeof s !== 'object') return;
    const fill = (to: number[], from: unknown) => {
      if (Array.isArray(from)) to.forEach((v, i) => (to[i] = Number.isFinite(from[i]) ? clamp(from[i] / 100) : v));
    };
    fill(this.traits, s.t);
    fill(this.skills, s.k);
    if (Array.isArray(s.b)) for (const [n, v] of s.b.slice(0, BONDS)) if (typeof n === 'string' && Number.isFinite(v)) this.bonds.set(n, clamp(v / 100, -1, 1));
    if (Array.isArray(s.m)) this.memories = s.m.filter((m) => typeof m?.text === 'string' && Number.isFinite(m.w)).slice(0, MEMORIES);
    if (Number.isFinite(s.o)) this.mood = clamp(s.o / 100, -1, 1);
    if (s.a && GOALS.includes(s.a.goal)) this.ambition = s.a;
    if (typeof s.say === 'string') this.thought = s.say.slice(0, 240);
  }
}

// ------------------------------------------------------------------ wanting

/** What somebody can see from where they stand. */
export interface Outlook {
  now: number;
  friend: boolean;
  /** Friends about, for company and for founding something. */
  friends: number;
  stranger: boolean;
  rival: boolean;
  pupil: boolean;
  teacher: boolean;
  /** Hollow, or a nest of theirs, close enough to do something about. */
  hollow: boolean;
  /** Something is burning that shouldn't be. */
  fire: boolean;
  /** 0 full … 1 empty: the tribe's larder. */
  famine: number;
  /** A realm at odds with theirs, and one worth robbing. */
  foe: boolean;
  prey: boolean;
  fellowship: boolean;
  /** Things lying about that belong to nobody. */
  litter: number;
  /** 0 fed … 1 starving, themselves. */
  hunger: number;
  night: boolean;
}

/** How much this person wants something now. 0: out of the question. */
export function desire(g: GoalId, w: Will, o: Outlook): number {
  const { bold, kind, curious, greedy, proud, playful } = Object.fromEntries(TRAITS.map((t) => [t, w.is(t)])) as Record<Trait, number>;
  let v = 0;
  switch (g) {
    case 'douse': return o.fire ? 0.8 + kind * 0.6 + bold * 0.3 : 0;
    case 'blast': return o.hollow ? bold * 1.6 - 0.3 : 0;
    case 'gift': v = o.friend ? 0.25 + kind * 0.6 - greedy * 0.3 : 0; break;
    case 'befriend': v = o.stranger ? 0.2 + playful * 0.25 + kind * 0.15 + (o.friends ? -0.05 * Math.min(4, o.friends) : 0.25) : 0; break;
    case 'reconcile': v = o.rival ? kind * 0.8 - proud * 0.6 : 0; break;
    case 'revenge': v = o.rival ? 0.25 + proud * 0.6 + bold * 0.2 - kind * 0.6 : 0; break;
    case 'arson': v = o.rival ? proud * 0.5 + bold * 0.4 - kind - 0.1 + (o.night ? 0.15 : 0) : 0; break;
    case 'feast': v = 0.4 + kind * 0.4 + playful * 0.3 - o.famine * 0.9; break;
    case 'music': v = playful * 0.65; break;
    case 'garden': v = 0.25 + w.can('farming') * 0.4 + o.famine * 0.4 + curious * 0.15; break;
    case 'cairn': v = 0.1 + proud * 0.35 + curious * 0.25 + w.can('craft') * 0.1; break;
    case 'wealth': v = greedy * 0.7; break;
    case 'teach': v = o.pupil ? 0.15 + kind * 0.35 + proud * 0.25 : 0; break;
    case 'learn': v = o.teacher ? 0.1 + curious * 0.7 : 0; break;
    case 'peace': v = o.foe ? kind * 0.5 + curious * 0.2 - 0.1 : 0; break;
    case 'plunder': v = o.prey ? greedy * 0.7 + bold * 0.4 - kind * 0.6 - 0.2 + o.famine * 0.3 : 0; break;
    case 'stock': v = o.litter ? 0.1 + Math.min(0.4, o.litter * 0.08) + kind * 0.2 + o.famine * 0.3 : 0; break;
    case 'eat': return o.hunger > 0.75 ? 1 + o.hunger : 0;
    case 'found': v = !o.fellowship && o.friends >= 3 ? 0.3 + proud * 0.5 + playful * 0.2 : 0; break;
  }
  if (v <= 0) return 0;
  // What was done lately has lost its shine.
  const last = w.done.get(g);
  if (last !== undefined) v *= clamp((o.now - last) / 900, 0.1, 1);
  if (w.ambition?.goal === g && w.ambition.until > o.now) v += 1;
  return v;
}

// ----------------------------------------------------------------- planning

/** What a plan can bring about. */
const FACTS = [
  'laid', 'fire', 'cooked', 'feast', 'met', 'given', 'hit', 'taught', 'learnt', 'sown', 'watered', 'one', 'two', 'cairn', 'music',
  'set', 'boom', 'doused', 'stashed', 'peace', 'plunder', 'founded', 'burnt', 'made-up', 'stocked', 'fed',
] as const;
export type Fact = (typeof FACTS)[number];
export const bit = (...f: Fact[]): number => f.reduce((m, x) => m | (1 << FACTS.indexOf(x)), 0);

/** One thing that can be done. */
export interface Deed {
  /** "verb" or "verb:kind". */
  id: string;
  /** What must be in their hands: a kind, null for nothing, undefined for whatever. */
  hold?: Kind | null;
  /** What is in their hands afterwards (undefined: the same). */
  then?: Kind | null;
  needs?: number;
  adds?: number;
  /** What it costs them: effort, risk, conscience. */
  cost: number;
}

export const WANT: Record<GoalId, number> = {
  gift: bit('given'), feast: bit('feast'), revenge: bit('hit'), wealth: bit('stashed'), teach: bit('taught'), learn: bit('learnt'), garden: bit('watered'),
  cairn: bit('cairn'), music: bit('music'), blast: bit('boom'), douse: bit('doused'), peace: bit('peace'), plunder: bit('plunder'), found: bit('founded'),
  arson: bit('burnt'), befriend: bit('met'), reconcile: bit('made-up'), stock: bit('stocked'), eat: bit('fed'),
};

/**
 * Only the deeds that could have a part in it: those that bring about what is wanted, or what those
 * need in turn. Without this, every idle possibility doubles the ways to be looked through.
 */
function bearing(want: number, facts: number, deeds: readonly Deed[]): Deed[] {
  let need = want & ~facts;
  const kinds = new Set<Kind | null>();
  const out = new Set<Deed>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const d of deeds) {
      if (out.has(d) || !((d.adds ?? 0) & need || (d.then !== undefined && kinds.has(d.then) && !d.adds))) continue;
      out.add(d);
      grew = true;
      need |= (d.needs ?? 0) & ~facts;
      if (d.hold !== undefined) kinds.add(d.hold);
    }
  }
  return [...out].map((d) => (d.adds && d.adds & ~need ? { ...d, adds: d.adds & need } : d));
}

/** States looked at before giving up: far more than any sensible plan takes. */
const PONDER = 1500;

/** The cheapest way from what is so to what is wanted, or null. */
export function plan(hold: Kind | null, facts: number, want: number, deeds: readonly Deed[], longest = 12): Deed[] | null {
  const useful = bearing(want, facts, deeds);
  interface Node { hold: Kind | null; facts: number; cost: number; steps: number; from: Node | null; by: Deed | null }
  const key = (h: Kind | null, f: number) => `${h}${f}`;
  const open: Node[] = [{ hold, facts, cost: 0, steps: 0, from: null, by: null }];
  const best = new Map<string, number>([[key(hold, facts), 0]]);
  for (let n = 0; open.length && n < PONDER; n++) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i;
    const at = open.splice(k, 1)[0];
    if ((at.facts & want) === want) {
      const out: Deed[] = [];
      for (let m: Node | null = at; m?.by; m = m.from) out.unshift(m.by);
      return out;
    }
    if (at.steps >= longest || at.cost > best.get(key(at.hold, at.facts))!) continue;
    for (const d of useful) {
      if (d.hold !== undefined && d.hold !== at.hold) continue;
      if (((d.needs ?? 0) & at.facts) !== (d.needs ?? 0)) continue;
      const h = d.then === undefined ? at.hold : d.then;
      const f = at.facts | (d.adds ?? 0);
      const cost = at.cost + d.cost;
      const id = key(h, f);
      if ((best.get(id) ?? Infinity) <= cost) continue;
      best.set(id, cost);
      open.push({ hold: h, facts: f, cost, steps: at.steps + 1, from: at, by: d });
    }
  }
  return null;
}

/**
 * What can be done with things, wherever they came from. (How to come by things depends on the
 * surroundings: deeds.ts adds that.) `c` is what weighs on this person's conscience.
 */
export function standingDeeds(c: { mean: number; shy: number }): Deed[] {
  const gifts: Kind[] = ['gem', 'basket', 'drum'];
  return [
    { id: 'lay', hold: 'log', then: null, adds: bit('laid'), cost: 1 },
    { id: 'light', hold: 'torch', then: null, needs: bit('laid'), adds: bit('fire'), cost: 1 },
    { id: 'cook', hold: 'basket', needs: bit('fire'), adds: bit('cooked'), cost: 2 },
    { id: 'feast', hold: 'basket', then: null, needs: bit('cooked'), adds: bit('feast'), cost: 2 },
    { id: 'meet', adds: bit('met'), cost: 2 + c.shy },
    ...gifts.map((k): Deed => ({ id: `give:${k}`, hold: k, then: null, adds: bit('given', 'met'), cost: 1 })),
    { id: 'sorry', needs: bit('given'), adds: bit('made-up'), cost: 1 },
    { id: 'hit', hold: 'stone', then: null, adds: bit('hit'), cost: 2 + c.mean },
    { id: 'burn', hold: 'torch', then: null, adds: bit('burnt'), cost: 3 + c.mean * 2 },
    { id: 'teach', needs: bit('met'), adds: bit('taught'), cost: 2 },
    { id: 'learn', needs: bit('met'), adds: bit('learnt'), cost: 2 },
    { id: 'sow', hold: 'seed', then: null, adds: bit('sown'), cost: 1 },
    { id: 'water', hold: 'bucket', then: null, needs: bit('sown'), adds: bit('watered'), cost: 1 },
    { id: 'stack', hold: 'stone', then: null, adds: bit('one'), cost: 1 },
    { id: 'stack2', hold: 'stone', then: null, needs: bit('one'), adds: bit('two'), cost: 1 },
    { id: 'stack3', hold: 'stone', then: null, needs: bit('two'), adds: bit('cairn'), cost: 1 },
    { id: 'play', hold: 'drum', adds: bit('music'), cost: 1 },
    { id: 'set', hold: 'keg', then: null, adds: bit('set'), cost: 3 },
    { id: 'blow', hold: 'torch', then: null, needs: bit('set'), adds: bit('boom'), cost: 3 },
    { id: 'douse', hold: 'bucket', then: null, adds: bit('doused'), cost: 1 },
    { id: 'stash', hold: 'gem', then: null, adds: bit('stashed'), cost: 1 },
    { id: 'envoy', hold: 'gem', then: null, adds: bit('peace'), cost: 4 },
    { id: 'store:drum', hold: 'drum', then: null, adds: bit('stocked'), cost: 1 },
    { id: 'store:keg', hold: 'keg', then: null, adds: bit('stocked'), cost: 1 },
    { id: 'store:log', hold: 'log', then: null, adds: bit('stocked'), cost: 1 },
    { id: 'store:stone', hold: 'stone', then: null, adds: bit('stocked'), cost: 1 },
    { id: 'store:basket', hold: 'basket', then: null, adds: bit('stocked'), cost: 1 },
    { id: 'store:gem', hold: 'gem', then: null, adds: bit('stocked'), cost: 1.5 },
    { id: 'eat', hold: 'basket', then: null, adds: bit('fed'), cost: 0.5 },
    { id: 'plunder', hold: null, adds: bit('plunder'), cost: 4 },
    // A fellowship is sworn round a fire.
    { id: 'found', needs: bit('fire'), adds: bit('founded'), cost: 2 },
  ];
}
