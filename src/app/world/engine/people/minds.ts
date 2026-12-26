/**
 * Learning from life. The trained networks (brains.json) are where each discipline starts, and they
 * stay as they are; what real fights in this universe change is each discipline's habits, and
 * those are saved with it.
 *
 * A habit is a lean on one of the network's outputs during a spar: how freely to use each power, and
 * whether to close in, circle or back off. There are only seven, because life offers few lessons: a
 * wielder spars about six times an hour. (Every number in the network used to be varied, 551 of
 * them. After 300 lessons the fighters were no better than before: it was all noise.)
 *
 * Every wielder fights with their own small variation of their discipline's habits. They are
 * paired, each trying the opposite of the other, so that whatever helped or hurt them both
 * cancels out. Spars are scored by how clearly they were won. Once a discipline has sparred
 * enough, it holds a "lesson": the shared habits move toward what worked, and everyone goes out
 * with something new to try. Against the Hollow everyone fights as trained: habits that win spars
 * can lose a battle.
 *
 * What to expect: styles, not strength. The trained networks are already close to the best these
 * habits could make them (12,000 spars of living, then 1,800 with and 1,800 without the habits:
 * 50.3% and 50.4% won). `tools/train.mjs --live` measures it again.
 *
 * The same spars keep the disciplines even: whoever keeps winning is made to hit a little softer in
 * spars, and whoever keeps losing a little harder (never against the Hollow).
 */
import { LESSON_SPARS } from '../../../../shared/stats';
import { N_OUT } from './brain';

/** What a discipline is called, and its four powers: enough to describe its habits to people. */
export interface SchoolInfo {
  id: string;
  name: string;
  css: string;
  powers: string[];
}

type SavedMember = [seed: number, score: number, spars: number, wins: number];

export interface SavedSchool extends Omit<SchoolInfo, 'id'> {
  habits: number[];
  lessons: number;
  /** How hard it hits in spars, 1 being as designed. */
  edge: number;
  /** All spars since it began learning habits. */
  won: number;
  lost: number;
  members: SavedMember[];
}

export interface SavedMinds {
  /** Training generation the networks under these habits come from. */
  from: number;
  /** Lessons held by all disciplines, ever. */
  lessons: number;
  /** By discipline id. Absent in saves from before habits (they carried whole networks). */
  schools?: Record<string, SavedSchool>;
}

export interface MemberRecord {
  /** Their variation is drawn from this seed, so it never needs saving itself. Partners share one. */
  seed: number;
  /** Sum of spar scores, each 0 (crushed) … 1 (untouched). */
  score: number;
  spars: number;
  wins: number;
}

/** Someone who learns: a Person, as far as this is concerned. */
export interface Pupil {
  /** What they lean toward in spars, one number per network output. */
  habits: Float32Array | null;
}

interface School {
  info: SchoolInfo;
  habits: Float32Array;
  lessons: number;
  edge: number;
  won: number;
  lost: number;
  pupils: Pupil[];
  members: MemberRecord[];
}

/** One per network output: the four powers, then close in, circle, back off. */
export const HABITS = N_OUT;
/** Never used in a spar, so spars can teach nothing about it: the great power. */
const UNTAUGHT = 3;
/** How far a member's own habits stray from the shared ones. */
export const SIGMA = 1.5;
/** How far a lesson moves the shared habits for a given advantage. */
const RATE = 1;
/** How much of a habit fades at each lesson unless it keeps paying. */
const FADE = 0.01;
/** Habits stay a lean, never a compulsion. */
const LIMIT = 4;
/** How much one spar shifts the handicap, and how far it can go. */
const EVEN = 0.0015;
const EDGE: [number, number] = [0.85, 1.18];

const fresh = (n: number): MemberRecord[] => {
  const out: MemberRecord[] = [];
  for (let i = 0; i < n; i++) out.push({ seed: i % 2 ? out[i - 1].seed : 1 + Math.floor(Math.random() * 2147483645), score: 0, spars: 0, wins: 0 });
  return out;
};

/** What a member tries, in units of SIGMA: the same every time for the same seed, and opposite for the second of a pair. */
export function variation(seed: number, second: boolean): Float32Array {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) rnd();
  const out = new Float32Array(HABITS);
  for (let i = 0; i < HABITS; i++) out[i] = (second ? -1 : 1) * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(rnd() * Math.PI * 2);
  out[UNTAUGHT] = 0;
  return out;
}

/** The shared habits after a lesson: a step along whatever the members who did better were trying. */
export function learn(habits: Float32Array, members: MemberRecord[]): Float32Array {
  const spars = members.reduce((n, m) => n + m.spars, 0);
  const next = habits.map((v) => v * (1 - FADE));
  if (!spars) return next;
  const usual = members.reduce((n, m) => n + m.score, 0) / spars;
  members.forEach((m, i) => {
    const v = variation(m.seed, i % 2 === 1);
    const gain = (m.score - usual * m.spars) / spars;
    for (let q = 0; q < HABITS; q++) next[q] += RATE * SIGMA * gain * v[q];
  });
  return next.map((v) => Math.max(-LIMIT, Math.min(LIMIT, v)));
}

const within = (v: unknown, lo: number, hi: number, otherwise: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : otherwise);
const whole = (v: unknown) => Math.floor(within(v, 0, 1e9, 0));

export class Minds {
  lessons = 0;
  /** Told when a discipline has learned something. */
  onLesson: ((disc: string) => void) | null = null;
  private readonly schools: School[] = [];
  private readonly byId = new Map<string, School>();
  private readonly guests: { school: School; p: Pupil }[] = [];
  private readonly seats = new Map<Pupil, { school: School; member: number }>();

  /**
   * `pupils[i]` are the members of discipline `infos[i]`, always in the same order; `edges` are the
   * handicaps to begin with, where not 1; `generation` is that of the networks they fight with.
   */
  constructor(
    private readonly generation: number,
    infos: SchoolInfo[],
    pupils: Pupil[][],
    edges: Record<string, number> = {},
  ) {
    infos.forEach((info, d) => {
      const school: School = { info, habits: new Float32Array(HABITS), lessons: 0, edge: edges[info.id] ?? 1, won: 0, lost: 0, pupils: pupils[d], members: fresh(pupils[d].length) };
      pupils[d].forEach((p, member) => this.seats.set(p, { school, member }));
      this.schools.push(school);
      this.byId.set(info.id, school);
    });
    this.apply();
  }

  /** Somebody new fights with a discipline's shared habits, without being one of those it learns from. */
  enrol(id: string, p: Pupil): void {
    const s = this.byId.get(id);
    if (!s) return;
    this.guests.push({ school: s, p });
    p.habits = Float32Array.from(s.habits);
  }

  /** How hard a discipline hits in spars. */
  edge(id: string): number {
    return this.byId.get(id)?.edge ?? 1;
  }

  /** A spar is over. `lead`: how clearly it was won, from 0 (by a hair) to 1 (untouched). */
  spar(winner: Pupil, loser: Pupil, lead: number): void {
    const w = this.seats.get(winner);
    const l = this.seats.get(loser);
    if (!w || !l) return;
    const score = 0.6 + 0.4 * within(lead, 0, 1, 0);
    this.note(w, score, true);
    this.note(l, 1 - score, false);
    if (w.school !== l.school) {
      w.school.edge = Math.max(EDGE[0], w.school.edge - EVEN);
      l.school.edge = Math.min(EDGE[1], l.school.edge + EVEN);
    }
    this.consider(w.school);
    if (l.school !== w.school) this.consider(l.school);
  }

  private note({ school, member }: { school: School; member: number }, score: number, won: boolean): void {
    const m = school.members[member];
    m.score += score;
    m.spars++;
    if (won) {
      m.wins++;
      school.won++;
    } else school.lost++;
  }

  private consider(school: School): void {
    if (school.members.reduce((n, m) => n + m.spars, 0) < LESSON_SPARS) return;
    school.habits = learn(school.habits, school.members);
    school.members = fresh(school.members.length);
    school.lessons++;
    this.lessons++;
    this.apply();
    this.onLesson?.(school.info.id);
  }

  /** Everyone goes out with their own habits. */
  private apply(): void {
    for (const s of this.schools) {
      s.members.forEach((m, i) => {
        const v = variation(m.seed, i % 2 === 1);
        s.pupils[i].habits = s.habits.map((h, q) => h + SIGMA * v[q]);
      });
    }
    for (const { school, p } of this.guests) p.habits = Float32Array.from(school.habits);
  }

  save(): SavedMinds {
    const short = (v: number, digits = 3) => +v.toFixed(digits);
    return {
      from: this.generation,
      lessons: this.lessons,
      schools: Object.fromEntries(
        this.schools.map((s) => [
          s.info.id,
          {
            name: s.info.name,
            css: s.info.css,
            powers: s.info.powers,
            habits: Array.from(s.habits, (v) => short(v)),
            lessons: s.lessons,
            edge: short(s.edge, 4),
            won: s.won,
            lost: s.lost,
            members: s.members.map((m): SavedMember => [m.seed, short(m.score), m.spars, m.wins]),
          },
        ]),
      ),
    };
  }

  /** Carry on from a save. Habits belong to the networks they were learned with: newly trained ones start without. */
  load(s: SavedMinds | undefined): void {
    if (!s || typeof s !== 'object') return;
    this.lessons = whole(s.lessons);
    for (const school of this.schools) {
      const k = s.schools?.[school.info.id];
      if (!k || typeof k !== 'object') continue;
      school.edge = within(k.edge, EDGE[0], EDGE[1], school.edge);
      school.won = whole(k.won);
      school.lost = whole(k.lost);
      school.lessons = whole(k.lessons);
      if (!(s.from >= this.generation) || !Array.isArray(k.habits) || k.habits.length !== HABITS) continue;
      school.habits = Float32Array.from(k.habits, (v) => within(v, -LIMIT, LIMIT, 0));
      const kept = Array.isArray(k.members) ? k.members : [];
      // Partners must share a seed, or their trials would not be opposites.
      const sound = kept.length === school.members.length && kept.every((m, i) => Array.isArray(m) && m[0] > 0 && m[0] < 2147483647 && Number.isInteger(m[0]) && (i % 2 === 0 || m[0] === kept[i - 1][0]));
      if (sound) school.members = kept.map(([seed, score, spars, wins]) => ({ seed, spars: whole(spars), wins: whole(wins), score: within(score, 0, whole(spars), 0) }));
    }
    this.apply();
  }
}
