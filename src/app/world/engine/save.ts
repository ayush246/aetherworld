/**
 * Persistent-universe save format and the offline "while you were away" history generator.
 * Pure TypeScript with no DOM or three.js imports, so the Node server can import it too.
 */

import type { SavedMinds } from './people/minds';
import type { SavedVenue } from './land/venue-plan';
import type { SavedWill } from './will/will';

export type SaveEventKind = 'combat' | 'rift' | 'duel' | 'travel' | 'ultimate' | 'fall' | 'life' | 'victory' | 'craft' | 'war' | 'pirate' | 'wild' | 'deed' | 'show' | 'venture';

export interface SavedEvent {
  time: number;
  kind: SaveEventKind;
  text: string;
  color: string;
  realm: string;
}

export interface SavedRealm {
  id: string;
  name: string;
  css: string;
}

export interface SavedPerson {
  kind: 'citizen' | 'wielder' | 'mentor';
  disc: string | null;
  /** Discipline display name, for titles. */
  discName: string | null;
  css: string;
  home: string;
  realm: string;
  name: string;
  /** Race id (see races.ts); absent in saves from before races existed. */
  race?: string;
  bio: string;
  /** Citizens' job title. */
  title?: string;
  wins: number;
  losses: number;
  kills: number;
  traveled: number;
  /** What is in their purse. Absent in older saves. */
  coins?: number;
  /** Fame, draughts on their belt, how good their gear is. Absent in older saves. */
  fame?: number;
  belt?: number;
  gear?: number;
  /** A citizen learning to fight: which discipline, and how far along (0…1). */
  drill?: [disc: string, done: number];
  /** What they are like, whom they care about, what they remember (will.ts). Absent in older saves. */
  will?: SavedWill;
}

/** The part of a work (works.ts) that history can change while the universe is closed. */
export interface SavedWork {
  name: string;
  by: string;
  lv: number;
  p: number;
  open: boolean;
  [k: string]: unknown;
}

/** Which layout of the world saved positions belong to: 1 was floating islands, 2 is the joined land. */
export const WORLD = 2;

export interface UniverseSave {
  version: 1;
  /** Absent in saves from before the realms were joined (WORLD 1). */
  world?: number;
  /** Wall-clock time of the save (ms since epoch). */
  savedAt: number;
  simTime: number;
  riftsOpened: number;
  defeated: number;
  realms: SavedRealm[];
  people: SavedPerson[];
  events: SavedEvent[];
  /** Fallen buildings by realm id: [building id, rebuild progress 0…1]. Absent in older saves. */
  ruins?: Record<string, [number, number][]>;
  /** Tribes' stores, towers and relations, resource nodes and Hollow nests (society.ts). Absent in older saves. */
  society?: {
    tribes?: Record<string, { store?: number[]; grown?: number; works?: SavedWork[]; [k: string]: unknown }>;
    nodes?: Record<string, number[]>;
    nests?: unknown[];
    factions?: unknown;
  };
  /** Where each realm's market, theatre, arena and so on stand (venue-plan.ts). Absent in older saves. */
  venues?: Record<string, SavedVenue[]>;
  /** Animals by realm and species (wildlife.ts), and the pirates' hoard and ships (pirates.ts). Absent in older saves. */
  wild?: unknown;
  pirates?: unknown;
  /** What the fighters have learned from life in this universe (minds.ts). Absent in older saves. */
  minds?: SavedMinds;
  /** Loose things (things.ts) and the fellowships people have founded (deeds.ts). Absent in older saves. */
  things?: unknown[];
  /** Who holds the lairs in the open country (lairs.ts). Absent in older saves. */
  lairs?: unknown[];
  fellowships?: { name: string; css: string; founder: string; realm: string; members: string[] }[];
}

export interface AwaySummary {
  /** Real seconds the universe was closed. */
  realSeconds: number;
  /** Seconds of history generated (capped). */
  simSeconds: number;
  spars: number;
  rifts: number;
  purged: number;
  journeys: number;
  derezzed: number;
  citizensLost: number;
  rankUps: string[];
  /** Most notable things that happened, newest first. */
  highlights: SavedEvent[];
}

/** History is generated for at most this much time away. */
const MAX_AWAY_SECONDS = 4 * 60 * 60;
/** Shorter absences are not worth a summary. */
export const MIN_AWAY_SECONDS = 60;

const RANKS: [number, string][] = [
  [30, 'Champion'],
  [16, 'Master'],
  [7, 'Warden'],
  [2, 'Adept'],
];

export function rankScore(wins: number, kills: number): number {
  return wins * 2 + kills * 0.25;
}

export function rankFor(wins: number, kills: number): string {
  const s = rankScore(wins, kills);
  for (const [min, name] of RANKS) if (s > min) return name;
  return 'Initiate';
}

export function isUniverseSave(v: unknown): v is UniverseSave {
  const s = v as UniverseSave;
  return (
    !!s &&
    s.version === 1 &&
    typeof s.savedAt === 'number' &&
    typeof s.simTime === 'number' &&
    Array.isArray(s.people) &&
    Array.isArray(s.realms) &&
    Array.isArray(s.events) &&
    s.people.length < 5000 &&
    s.events.length < 1000
  );
}

/**
 * Advance a saved universe by the time it was closed, writing plausible history:
 * spars between wielders (stronger ones win more often), rifts that the realm's
 * defenders repel (sometimes at a cost), and journeys between realms.
 * Coarse two-minute ticks keep it fast even for a long absence.
 */
export function catchUp(save: UniverseSave, realSeconds: number, rand: () => number = Math.random): { save: UniverseSave; away: AwaySummary } {
  const s: UniverseSave = structuredClone(save);
  const simSeconds = Math.min(Math.max(0, realSeconds), MAX_AWAY_SECONDS);
  const away: AwaySummary = {
    realSeconds, simSeconds, spars: 0, rifts: 0, purged: 0, journeys: 0, derezzed: 0, citizensLost: 0, rankUps: [], highlights: [],
  };
  const realmName = new Map(s.realms.map((r) => [r.id, r.name]));
  const nexus = s.realms.find((r) => r.id === 'nexus')?.id ?? s.realms[0]?.id;
  const pick = <T>(a: T[]): T => a[Math.floor(rand() * a.length)];
  const wielders = s.people.filter((p) => p.kind === 'wielder');
  const fighters = s.people.filter((p) => p.kind !== 'citizen');
  const citizens = s.people.filter((p) => p.kind === 'citizen');
  const log: SavedEvent[] = [];
  const push = (e: Omit<SavedEvent, 'time'>, t: number, highlight = false) => {
    const ev = { ...e, time: t };
    log.push(ev);
    if (highlight) away.highlights.push(ev);
  };
  const title = (p: SavedPerson) => `${p.discName ?? ''} ${rankFor(p.wins, p.kills)}`.trim();

  const TICK = 120;
  for (let t = TICK; t <= simSeconds; t += TICK) {
    const now = s.simTime + t;
    // Spars: about two per tick, rank-weighted.
    for (let k = 0; k < 2; k++) {
      const a = pick(wielders);
      const rivals = wielders.filter((w) => w !== a && w.realm === a.realm);
      if (!a || !rivals.length) continue;
      const b = pick(rivals);
      const edge = Math.max(-0.25, Math.min(0.25, (rankScore(a.wins, a.kills) - rankScore(b.wins, b.kills)) * 0.02));
      const [win, lose] = rand() < 0.5 + edge ? [a, b] : [b, a];
      const before = rankFor(win.wins, win.kills);
      win.wins++;
      away.spars++;
      push({ kind: 'duel', text: `${win.name} bested ${lose.name} in a spar`, color: win.css, realm: realmName.get(win.realm) ?? '' }, now);
      const after = rankFor(win.wins, win.kills);
      if (after !== before) {
        away.rankUps.push(`${win.name} → ${after}`);
        push({ kind: 'life', text: `${win.name} rose to ${title(win)}`, color: win.css, realm: realmName.get(win.realm) ?? '' }, now, true);
      }
    }
    // Rifts: roughly two per tick across the universe.
    for (let k = 0; k < 2; k++) {
      const realm = rand() < 0.15 ? nexus : pick(s.realms).id;
      const defenders = fighters.filter((p) => p.realm === realm);
      const hollow = 7 + Math.floor(rand() * 8);
      const brute = rand() < 0.4;
      away.rifts++;
      s.riftsOpened++;
      away.purged += hollow;
      s.defeated += hollow;
      const name = realmName.get(realm) ?? '';
      if (!defenders.length) {
        const lost = 1 + Math.floor(rand() * 3);
        away.citizensLost += lost;
        push({ kind: 'rift', text: `A rift ravaged ${name} unopposed; ${lost} citizens derezzed`, color: '#ff4a64', realm: name }, now, true);
        continue;
      }
      let top = defenders[0];
      for (let h = 0; h < hollow; h++) {
        const d = pick(defenders);
        const before = rankFor(d.wins, d.kills);
        d.kills++;
        if (rankFor(d.wins, d.kills) !== before) {
          away.rankUps.push(`${d.name} → ${rankFor(d.wins, d.kills)}`);
          push({ kind: 'life', text: `${d.name} rose to ${title(d)}`, color: d.css, realm: name }, now, true);
        }
        if (d.kills > top.kills) top = d;
      }
      if (rand() < 0.15) {
        const fallen = pick(defenders);
        fallen.losses++;
        away.derezzed++;
        fallen.realm = fallen.kind === 'mentor' ? fallen.home : nexus;
        push({ kind: 'fall', text: `${fallen.name} was derezzed holding ${name}`, color: '#ff5a6e', realm: name }, now, true);
      }
      if (rand() < 0.25) away.citizensLost++;
      push(
        { kind: 'victory', text: `${name} repelled a rift${brute ? ' and its Brute' : ''}; ${top.name} led the defence`, color: '#7dffb0', realm: name },
        now,
        brute && rand() < 0.3,
      );
    }
    // Journeys.
    for (const w of wielders) {
      if (rand() > 0.12) continue;
      const others = s.realms.filter((r) => r.id !== w.realm);
      const dest = rand() < 0.35 ? w.home : (pick(others)?.id ?? w.realm);
      if (dest === w.realm) continue;
      w.realm = dest;
      w.traveled++;
      away.journeys++;
      if (rand() < 0.15) push({ kind: 'travel', text: `${w.name} journeyed to ${realmName.get(dest)}`, color: w.css, realm: realmName.get(dest) ?? '' }, now);
    }
    for (const c of citizens) {
      if (rand() > 0.04) continue;
      c.realm = pick(s.realms).id;
      c.traveled++;
    }
  }

  // Residents kept rebuilding while the universe was closed.
  if (s.ruins) {
    let rebuilt = 0;
    for (const id of Object.keys(s.ruins)) {
      s.ruins[id] = s.ruins[id]
        .map(([b, p]): [number, number] => [b, p + simSeconds / 400])
        .filter(([, p]) => p < 1 || (rebuilt++, false));
    }
    if (rebuilt) push({ kind: 'life', text: `${rebuilt} fallen ${rebuilt === 1 ? 'house was' : 'houses were'} rebuilt while you were away`, color: '#9dffb0', realm: '' }, s.simTime + simSeconds, true);
  }

  // Whoever was in the middle of making something finished it.
  for (const [id, t] of Object.entries(s.society?.tribes ?? {})) {
    if (!Array.isArray(t.works) || simSeconds < 300) continue;
    const realm = s.realms.find((r) => r.id === id);
    for (const w of t.works) {
      if (!w?.open) continue;
      const improved = w.lv > 0;
      w.lv = Math.min(3, (w.lv | 0) + 1);
      w.p = 0;
      w.open = false;
      push({ kind: 'craft', text: improved ? `${w.name} was improved` : `${w.by} finished ${w.name}`, color: realm?.css ?? '#9dffb0', realm: realm?.name ?? '' }, s.simTime + Math.min(simSeconds, 300), true);
    }
  }

  // Tribes kept gathering, and the land grew back.
  if (s.society && simSeconds > 0) {
    for (const t of Object.values(s.society.tribes ?? {})) {
      if (!Array.isArray(t.store)) continue;
      t.store = t.store.map((v, i) => Math.min([90, 70, 70, 55][i] ?? 60, Math.max(Number(v) || 0, (Number(v) || 0) + simSeconds / 150)));
    }
    if (s.society.nodes) for (const id of Object.keys(s.society.nodes)) s.society.nodes[id] = s.society.nodes[id].map((v) => (Number(v) || 0) + simSeconds / 40);
    if (simSeconds > 600) push({ kind: 'life', text: 'The tribes gathered and stored while you were away', color: '#9dffb0', realm: '' }, s.simTime + simSeconds);
  }

  s.simTime += simSeconds;
  s.events = [...log.reverse(), ...s.events].slice(0, 50);
  away.highlights = away.highlights.reverse().slice(0, 6);
  away.rankUps = [...new Set(away.rankUps)];
  return { save: s, away };
}
