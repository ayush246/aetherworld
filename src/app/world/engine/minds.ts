/**
 * Learning from life. The trained networks (brains.json) are where each discipline starts;
 * this keeps improving them from what really happens in the universe, and is saved with it.
 *
 * Every wielder fights with their own small variation of their discipline's network. Spars won
 * and lost, Hollow felled and deaths are counted against that variation. Once a discipline's
 * members have fought enough between them, they hold a "lesson": the shared network moves a
 * little toward the variations that did well (the same evolution strategy the trainer uses, but
 * with real fights as the test), and everyone goes out with a new variation. Mentors always use
 * the shared network. A weak pull toward the trained network stops a run of luck from
 * unlearning it.
 */
import { N_PARAMS, type Brains } from './brain';

export interface SavedMinds {
  /** Training generation the networks grew from. */
  from: number;
  lessons: number;
  /** Discipline id → the shared network as it is now. */
  brains: Record<string, number[]>;
  /** Discipline id → each member's variation and record since the last lesson. */
  members?: Record<string, [seed: number, wins: number, spars: number, kills: number, deaths: number][]>;
}

export interface MemberRecord {
  /** The variation is drawn from this seed, so it never needs saving itself. */
  seed: number;
  wins: number;
  spars: number;
  kills: number;
  deaths: number;
}

interface Pupil {
  brainSlot: number;
}

interface School {
  id: string;
  /** The network as trained, which `base` is gently held to. */
  trained: Float32Array;
  base: Float32Array;
  slots: number[];
  members: MemberRecord[];
}

/** How far a member's own variation strays from the shared network. */
export const SIGMA = 0.05;
const RATE = 0.002;
const PULL = 0.002;
/** A lesson needs this much experience in all, and this much from each of four members. */
const LESSON_AT = 14;
const EACH = 2;
/** Felling one Hollow says less about a fighter than winning a spar. */
const KILL = 0.1;

const fresh = (): MemberRecord => ({ seed: 1 + Math.floor(Math.random() * 2147483645), wins: 0, spars: 0, kills: 0, deaths: 0 });

/** Standard normal noise, the same every time for the same seed. */
export function noise(seed: number): Float32Array {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) rnd();
  const out = new Float32Array(N_PARAMS);
  for (let i = 0; i < N_PARAMS; i += 2) {
    const r = Math.sqrt(-2 * Math.log(rnd()));
    const a = rnd() * Math.PI * 2;
    out[i] = r * Math.cos(a);
    if (i + 1 < N_PARAMS) out[i + 1] = r * Math.sin(a);
  }
  return out;
}

const experience = (m: MemberRecord) => m.spars + m.deaths + m.kills * KILL;
/** 0…1, starting at a half so that one lucky fight does not decide it. */
export const standing = (m: MemberRecord) => (m.wins + m.kills * KILL + 1) / (experience(m) + 2);

/** Where the shared network goes after a lesson. */
export function learn(base: Float32Array, trained: Float32Array, members: MemberRecord[]): Float32Array {
  const pupils = members.filter((m) => experience(m) >= EACH).sort((a, b) => standing(a) - standing(b));
  const n = pupils.length;
  const next = Float32Array.from(base);
  if (n < 2) return next;
  for (let i = 0; i < n; ) {
    // Equal standing, equal say.
    let j = i;
    while (j + 1 < n && standing(pupils[j + 1]) === standing(pupils[i])) j++;
    const w = (i + j) / 2 / (n - 1) - 0.5;
    for (; i <= j; i++) {
      if (!w) continue;
      const e = noise(pupils[i].seed);
      const k = (RATE * w) / (n * SIGMA);
      for (let q = 0; q < N_PARAMS; q++) next[q] += k * e[q];
    }
  }
  for (let q = 0; q < N_PARAMS; q++) next[q] -= (base[q] - trained[q]) * PULL;
  return next;
}

export class Minds {
  lessons = 0;
  /** Told when a discipline has learned something. */
  onLesson: ((disc: string) => void) | null = null;
  private readonly schools: School[] = [];
  private readonly bySlot = new Map<number, { school: School; member: number }>();

  /** `ids[i]` is the discipline in slot i of `brains`; `pupils` are its members, always in the same order. */
  constructor(
    private readonly brains: Brains,
    ids: string[],
    pupils: Pupil[][],
  ) {
    let slot = ids.length;
    ids.forEach((id, d) => {
      const trained = Float32Array.from(brains.getSlot(d));
      const school: School = { id, trained, base: Float32Array.from(trained), slots: [], members: [] };
      for (const p of pupils[d]) {
        this.bySlot.set(slot, { school, member: school.members.length });
        school.slots.push(slot);
        school.members.push(fresh());
        p.brainSlot = slot++;
      }
      this.schools.push(school);
    });
    this.apply();
  }

  spar(winnerSlot: number, loserSlot: number): void {
    const w = this.record(winnerSlot);
    const l = this.record(loserSlot);
    if (w) {
      w.wins++;
      w.spars++;
    }
    if (l) l.spars++;
    this.consider(winnerSlot);
    this.consider(loserSlot);
  }

  felled(slot: number): void {
    const m = this.record(slot);
    if (!m) return;
    m.kills++;
    this.consider(slot);
  }

  died(slot: number): void {
    const m = this.record(slot);
    if (!m) return;
    m.deaths++;
    this.consider(slot);
  }

  private record(slot: number): MemberRecord | null {
    const at = this.bySlot.get(slot);
    return at ? at.school.members[at.member] : null;
  }

  private consider(slot: number): void {
    const school = this.bySlot.get(slot)?.school;
    if (!school) return;
    if (school.members.reduce((n, m) => n + experience(m), 0) < LESSON_AT) return;
    if (school.members.filter((m) => experience(m) >= EACH).length < Math.min(4, school.members.length)) return;
    school.base = learn(school.base, school.trained, school.members);
    school.members = school.members.map(fresh);
    this.lessons++;
    this.apply();
    this.onLesson?.(school.id);
  }

  /** Hand everyone their network. */
  private apply(): void {
    const slots: Float32Array[] = this.schools.map((s) => s.base);
    for (const s of this.schools) {
      s.members.forEach((m, i) => {
        const e = noise(m.seed);
        slots[s.slots[i]] = s.base.map((v, q) => v + SIGMA * e[q]);
      });
    }
    this.brains.setSlots(slots);
  }

  save(): SavedMinds {
    const short = (a: Float32Array) => Array.from(a, (v) => +v.toFixed(5));
    return {
      from: this.brains.generation,
      lessons: this.lessons,
      brains: Object.fromEntries(this.schools.map((s) => [s.id, short(s.base)])),
      members: Object.fromEntries(this.schools.map((s) => [s.id, s.members.map((m) => [m.seed, m.wins, m.spars, m.kills, m.deaths] as [number, number, number, number, number])])),
    };
  }

  /** Carry on from a save. Networks trained since then replace the lived ones, which grew from older training. */
  load(s: SavedMinds | undefined): void {
    if (!s || typeof s.brains !== 'object' || !s.brains) return;
    this.lessons = Math.max(0, Number(s.lessons) || 0);
    if (!(s.from >= this.brains.generation)) return;
    for (const school of this.schools) {
      const b = s.brains[school.id];
      if (!Array.isArray(b) || b.length !== N_PARAMS || !b.every(Number.isFinite)) continue;
      school.base = Float32Array.from(b);
      const kept = s.members?.[school.id];
      if (!Array.isArray(kept)) continue;
      school.members = school.members.map((m, i) => {
        const k = kept[i];
        if (!Array.isArray(k) || k.length !== 5 || !k.every((v) => Number.isInteger(v) && v >= 0) || !(k[0] > 0 && k[0] < 2147483647)) return m;
        return { seed: k[0], wins: k[1], spars: k[2], kills: k[3], deaths: k[4] };
      });
    }
    this.apply();
  }
}
