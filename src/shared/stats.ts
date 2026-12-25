/**
 * What the statistics pages and the server agree on. Pure TypeScript with no DOM, three.js or
 * Node imports: the server turns saves into these, the pages draw them.
 */
import { FACTIONS, type FactionId } from '../app/world/engine/society/factions';
import type { SavedEvent, UniverseSave } from '../app/world/engine/save';
import { rankFor, rankScore } from '../app/world/engine/save';

/** The order of the numbers in a tribe's store. */
export const RESOURCES = ['Food', 'Wood', 'Stone', 'Aether'] as const;

/** The universe at one moment, small enough to keep thousands of. */
export interface Sample {
  /** Universe time, seconds. */
  t: number;
  /** Wall-clock time, ms since epoch. */
  at: number;
  wielders: number;
  citizens: number;
  /** Rifts opened, Hollow purged and spars fought since the beginning. */
  rifts: number;
  purged: number;
  spars: number;
  /** People in each realm. */
  pop: Record<string, number>;
  /** Food, wood, stone and aether in each realm. */
  stores: Record<string, number[]>;
  /** Realms held by each faction. */
  held: Record<string, number>;
  /** Pairs of factions at war. */
  wars: number;
  /** Animals by realm, then species. */
  wild: Record<string, Record<string, number>>;
  /** Lessons the fighters have held. Absent in samples from before they were counted. */
  lessons?: number;
  /** What the pirates hold now, and all they ever took. */
  hoard: number;
  taken: number;
}

/** One line of the people table. */
export interface PersonStat {
  name: string;
  kind: 'citizen' | 'wielder' | 'mentor';
  race: string;
  /** "Arcane Adept" or "Merchant". */
  role: string;
  color: string;
  homeId: string;
  home: string;
  realmId: string;
  realm: string;
  faction: string | null;
  wins: number;
  losses: number;
  purged: number;
  journeys: number;
  score: number;
  bio: string;
}

export interface FactionStat {
  id: FactionId;
  name: string;
  motto: string;
  realms: { id: string; name: string; taken: boolean; unrest: number }[];
  people: number;
  wielders: number;
  purged: number;
}

export interface FrontStat {
  a: FactionId;
  b: FactionId;
  war: boolean;
  tension: number;
  weary: number;
  truce: boolean;
}

export interface RealmStat {
  id: string;
  name: string;
  color: string;
  holder: string | null;
  wielders: number;
  citizens: number;
  stores: number[];
  towers: number;
  works: number;
  animals: number;
}

/** Spars a discipline fights between lessons (minds.ts keeps to it). */
export const LESSON_SPARS = 40;

/** What a discipline has learned from life. */
export interface SchoolStat {
  id: string;
  name: string;
  color: string;
  powers: string[];
  /** Leans toward (+) or away from (-) each power, then closing in, circling and backing off. */
  habits: number[];
  lessons: number;
  edge: number;
  won: number;
  lost: number;
  /** Spars fought since the last lesson. */
  sinceLesson: number;
}

export interface Summary {
  savedAt: number;
  simTime: number;
  now: Sample;
  realms: RealmStat[];
  factions: FactionStat[];
  fronts: FrontStat[];
  schools: SchoolStat[];
}

export interface ChronicleEvent extends SavedEvent {
  id: number;
}

export interface ChroniclePage {
  total: number;
  events: ChronicleEvent[];
}

/** How the server and its files are doing. */
export interface ServerInfo {
  node: string;
  uptime: number;
  memory: number;
  saveBytes: number;
  historyBytes: number;
  samples: number;
  events: number;
  /** When the newest spare copy of the save was made (null: none yet). */
  backupAt: number | null;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

interface FactionsPart {
  held?: Record<string, string>;
  unrest?: Record<string, number>;
  fronts?: { a: FactionId; b: FactionId; war?: boolean; tension?: number; weary?: number; truce?: number }[];
}
const factionsOf = (s: UniverseSave): FactionsPart => (s.society?.factions ?? {});

/** Who holds a realm; saves from before the factions fought have everyone at home. */
function holder(s: UniverseSave, realm: string): string | null {
  return factionsOf(s).held?.[realm] ?? FACTIONS.find((f) => f.homes.includes(realm))?.id ?? null;
}

export function sampleOf(s: UniverseSave): Sample {
  const pop: Record<string, number> = Object.fromEntries(s.realms.map((r) => [r.id, 0]));
  const held: Record<string, number> = Object.fromEntries(FACTIONS.map((f) => [f.id, 0]));
  let wielders = 0;
  let spars = 0;
  for (const p of s.people) {
    if (p.kind !== 'citizen') wielders++;
    spars += num(p.wins);
    if (p.realm in pop) pop[p.realm]++;
  }
  for (const r of s.realms) {
    const f = holder(s, r.id);
    if (f) held[f] = (held[f] ?? 0) + 1;
  }
  const pirates = (s.pirates ?? {}) as { hoard?: number; taken?: number };
  return {
    t: Math.round(s.simTime),
    at: s.savedAt,
    wielders,
    citizens: s.people.length - wielders,
    rifts: num(s.riftsOpened),
    purged: num(s.defeated),
    spars,
    pop,
    stores: Object.fromEntries(s.realms.map((r) => [r.id, (s.society?.tribes?.[r.id]?.store ?? []).map((v) => Math.round(num(v)))])),
    held,
    wars: (factionsOf(s).fronts ?? []).filter((f) => f.war).length,
    wild: (s.wild ?? {}) as Sample['wild'],
    lessons: num(s.minds?.lessons),
    hoard: num(pirates.hoard),
    taken: num(pirates.taken),
  };
}

export function peopleOf(s: UniverseSave): PersonStat[] {
  const names = new Map(s.realms.map((r) => [r.id, r.name]));
  return s.people.map((p) => ({
    name: p.name,
    kind: p.kind,
    race: p.race ?? 'human',
    role: p.kind === 'citizen' ? (p.title ?? 'Citizen') : p.kind === 'mentor' ? `${p.discName ?? ''} Grandmaster`.trim() : `${p.discName ?? ''} ${rankFor(p.wins, p.kills)}`.trim(),
    color: p.css,
    homeId: p.home,
    home: names.get(p.home) ?? p.home,
    realmId: p.realm,
    realm: names.get(p.realm) ?? p.realm,
    faction: holder(s, p.home),
    wins: num(p.wins),
    losses: num(p.losses),
    purged: num(p.kills),
    journeys: num(p.traveled),
    score: Math.round(rankScore(num(p.wins), num(p.kills))),
    bio: p.bio,
  }));
}

export function summaryOf(s: UniverseSave): Summary {
  const now = sampleOf(s);
  const people = peopleOf(s);
  const { unrest = {}, fronts = [] } = factionsOf(s);
  return {
    savedAt: s.savedAt,
    simTime: s.simTime,
    now,
    realms: s.realms.map((r) => {
      const here = people.filter((p) => p.realmId === r.id);
      const tribe = s.society?.tribes?.[r.id];
      return {
        id: r.id,
        name: r.name,
        color: r.css,
        holder: holder(s, r.id),
        wielders: here.filter((p) => p.kind !== 'citizen').length,
        citizens: here.filter((p) => p.kind === 'citizen').length,
        stores: now.stores[r.id],
        towers: Array.isArray(tribe?.['towers']) ? tribe['towers'].length : 0,
        works: (tribe?.works ?? []).filter((w) => w.lv > 0).length,
        animals: Object.values(now.wild[r.id] ?? {}).reduce((a, b) => a + b, 0),
      };
    }),
    factions: FACTIONS.map((f) => {
      const mine = people.filter((p) => p.faction === f.id);
      return {
        id: f.id,
        name: f.name,
        motto: f.motto,
        realms: s.realms.filter((r) => holder(s, r.id) === f.id).map((r) => ({ id: r.id, name: r.name, taken: !f.homes.includes(r.id), unrest: num(unrest[r.id]) })),
        people: mine.length,
        wielders: mine.filter((p) => p.kind !== 'citizen').length,
        purged: mine.reduce((a, p) => a + p.purged, 0),
      };
    }),
    fronts: fronts.map((f) => ({ a: f.a, b: f.b, war: !!f.war, tension: num(f.tension), weary: num(f.weary), truce: num(f.truce) > s.simTime })),
    schools: Object.entries(s.minds?.schools ?? {}).map(([id, k]) => ({
      id,
      name: k.name,
      color: k.css,
      powers: k.powers,
      habits: k.habits.map(num),
      lessons: num(k.lessons),
      edge: num(k.edge) || 1,
      won: num(k.won),
      lost: num(k.lost),
      sinceLesson: k.members.reduce((n, m) => n + num(m[2]), 0),
    })),
  };
}
