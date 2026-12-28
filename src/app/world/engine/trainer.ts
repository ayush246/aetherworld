/**
 * Headless trainer for the learned combat tactics (loaded only with ?train).
 *
 * Evolution strategies, all disciplines at once. Each generation, every discipline's current
 * network ("base") gets `pairs` random directions ε; the candidates base ± σε each fight
 * `duels` spars against other disciplines' base networks and `gauntlets` solo fights against
 * a small Hollow pack. Candidates are ranked within their discipline and the base moves along
 * the rank-weighted sum of directions. TensorFlow.js does the noise and the update maths;
 * the episodes themselves run in the real simulation, so whatever the networks learn is
 * learned against the real game.
 *
 * Driven by tools/train.mjs, which polls `window.__aetherTrain` and saves public/brains.json.
 */
import * as THREE from 'three';
import * as tf from '@tensorflow/tfjs-core';
import type { Ctx, WorldHandle } from './ctx';
import type { Realm } from './land/realm';
import { Person } from './people/people';
import { Hollow, type HollowKind } from './hollow/hollow';
import { Minion } from './powers/minions';
import { DISCIPLINES } from './powers/powers';
import { N_PARAMS, ruleParams, isBrainFile, type BrainFile } from './people/brain';
import type { SavedMinds } from './people/minds';

export interface TrainOptions {
  generations: number;
  /** Antithetic pairs per discipline per generation (candidates = 2 × pairs). */
  pairs: number;
  sigma: number;
  lr: number;
  duels: number;
  gauntlets: number;
  speed: number;
  /** Max episodes running at once. */
  concurrent: number;
}

export interface GenLog {
  generation: number;
  simSeconds: number;
  realSeconds: number;
  episodes: number;
  timeouts: number;
  /** Per discipline: candidates' mean spar win rate, gauntlet score, gauntlet clear and death rates. */
  disc: Record<string, { win: number; gauntlet: number; clear: number; death: number }>;
  /** Mean distance moved from the rule network (RMS over parameters). */
  drift: Record<string, number>;
}

interface Job {
  kind: 'duel' | 'gauntlet';
  disc: number;
  /** Candidate index, or -1 when evaluating. */
  cand: number;
  slot: number;
  /** Duel: opponent discipline and its slot. */
  opp: number;
  oppSlot: number;
  pack: HollowKind[];
  /** Fights with the habits learned by `startLiving`. */
  lived?: boolean;
}

interface Live {
  job: Job;
  a: Person;
  b: Person | null;
  hollow: Hollow[];
  start: number;
  spot: Spot;
  done: boolean;
  winner: Person | null;
  /** Duel: health lead (own − opponent's, as fractions) when the spar ended. */
  lead: number;
  /** Gauntlet: sim time the pack was cleared or the fighter fell, and the fighter's health then. */
  endAt: number;
  endHp: number;
}

interface Spot {
  realm: Realm;
  x: number;
  z: number;
  kind: 'duel' | 'gauntlet';
}

interface Score {
  duel: number[];
  gauntlet: number[];
  wins: number;
  duels: number;
  clears: number;
  deaths: number;
  gauntlets: number;
}

const DUEL_CAP = 120;
const GAUNTLET_CAP = 60;
const PACKS: HollowKind[][] = [
  ['wisp', 'wisp', 'wisp', 'sentinel', 'sentinel'],
  ['wisp', 'wisp', 'sentinel', 'brute'],
  ['sentinel', 'sentinel', 'brute'],
];
/** Fights that a good network still loses, so there is always something left to learn. */
const HARD_PACKS: HollowKind[][] = [
  ['wisp', 'wisp', 'wisp', 'wisp', 'wisp', 'sentinel', 'sentinel', 'sentinel', 'brute'],
  ['sentinel', 'sentinel', 'sentinel', 'sentinel', 'brute'],
  ['sentinel', 'sentinel', 'brute', 'brute'],
];
/** Share of training spars fought against the hand-written rules, so beating them is never forgotten. */
const RULE_SPARS = 0.3;

const TRAIN_PACKS = [...PACKS, ...HARD_PACKS, ...HARD_PACKS];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Trainer {
  status = 'idle';
  generation = 0;
  running = false;
  readonly log: GenLog[] = [];
  lastEval: unknown = null;
  /** What was learned by `startLiving`. */
  lived: SavedMinds | null = null;
  error: string | null = null;
  private base: Float32Array[];
  private readonly rules: Float32Array[];
  /** Who evaluations compare against: the rules, or an earlier set of networks. */
  private rivals: Float32Array[];
  private stopReq = false;
  private benchedAll = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly handle: WorldHandle,
  ) {
    this.rules = DISCIPLINES.map((_, i) => ruleParams(i + 1));
    this.rivals = this.rules;
    const b = ctx.sim.brains;
    this.base = DISCIPLINES.map((_, i) => Float32Array.from(b.getSlot(i) ?? this.rules[i]));
    this.generation = b.generation;
  }

  /** Continue from saved weights (e.g. an earlier run's brains.json). */
  load(file: unknown): boolean {
    if (!isBrainFile(file)) return false;
    this.base = DISCIPLINES.map((d, i) => (file.brains[d.id] ? Float32Array.from(file.brains[d.id]) : this.rules[i]));
    this.generation = file.generation;
    return true;
  }

  /** Evaluate against these networks instead of the rules. */
  against(file: unknown): boolean {
    if (!isBrainFile(file)) return false;
    this.rivals = DISCIPLINES.map((d, i) => (file.brains[d.id] ? Float32Array.from(file.brains[d.id]) : this.rules[i]));
    return true;
  }

  toFile(): BrainFile {
    const brains: Record<string, number[]> = {};
    DISCIPLINES.forEach((d, i) => (brains[d.id] = Array.from(this.base[i], (v) => +v.toFixed(5))));
    return { version: 1, generation: this.generation, brains, trainedAt: new Date().toISOString() };
  }

  stop(): void {
    this.stopReq = true;
  }

  /** Start training in the background; poll `status`, `log` and `toFile()`. */
  start(opts: Partial<TrainOptions> = {}): void {
    if (this.running) return;
    const o: TrainOptions = { generations: 20, pairs: 6, sigma: 0.1, lr: 0.03, duels: 2, gauntlets: 1, speed: 24, concurrent: 24, ...opts };
    this.running = true;
    this.stopReq = false;
    this.error = null;
    this.train(o)
      .catch((e: unknown) => (this.error = String((e as Error | null)?.stack ?? e)))
      .finally(() => {
        this.running = false;
      });
  }

  /** Compare the current networks against the rivals (the untrained rule copies unless `against` was called). */
  startEval(opts: { episodes?: number; speed?: number; concurrent?: number } = {}): void {
    if (this.running) return;
    this.running = true;
    this.error = null;
    this.evaluate(opts.episodes ?? 8, opts.speed ?? 24, opts.concurrent ?? 24)
      .then((r) => (this.lastEval = r))
      .catch((e: unknown) => (this.error = String((e as Error | null)?.stack ?? e)))
      .finally(() => {
        this.running = false;
      });
  }

  /**
   * Live a long time quickly: `spars` spars between everyone, learning from them exactly as the
   * real universe does (minds.ts). `startEval` then says whether that did any good.
   */
  startLiving(spars: number, opts: { speed?: number; concurrent?: number } = {}): void {
    if (this.running) return;
    this.running = true;
    this.error = null;
    this.live(spars, opts.speed ?? 24, opts.concurrent ?? 24)
      .catch((e: unknown) => (this.error = String((e as Error | null)?.stack ?? e)))
      .finally(() => {
        this.running = false;
      });
  }

  private async live(spars: number, speed: number, concurrent: number): Promise<void> {
    const { sim } = this.ctx;
    this.prepareWorld(speed);
    sim.brains.setSlots(this.base);
    sim.startLearning();
    const minds = sim.minds!;
    const jobs: Job[] = Array.from({ length: spars }, () => {
      const disc = Math.floor(Math.random() * DISCIPLINES.length);
      const opp = (disc + 1 + Math.floor(Math.random() * (DISCIPLINES.length - 1))) % DISCIPLINES.length;
      return { kind: 'duel', disc, cand: 0, slot: disc, opp, oppSlot: opp, pack: [] };
    });
    await this.runJobs(jobs, concurrent, () => undefined, 'living');
    this.lived = minds.save();
    sim.minds = null;
    for (const p of sim.people) p.habits = null;
    this.status = 'lived';
  }

  // ------------------------------------------------------------ training

  private async train(o: TrainOptions): Promise<void> {
    this.prepareWorld(o.speed);
    const D = DISCIPLINES.length;
    const C = o.pairs * 2;
    for (let g = 0; g < o.generations && !this.stopReq; g++) {
      const t0 = performance.now();
      const sim0 = this.ctx.sim.time;
      // Noise: one [pairs, N_PARAMS] block per discipline, from TensorFlow.js.
      const eps = DISCIPLINES.map(() => {
        const t = tf.randomNormal([o.pairs, N_PARAMS]);
        const v = t.dataSync() as Float32Array;
        t.dispose();
        return Float32Array.from(v);
      });
      // Slots: 0..D-1 base networks (opponents), then each discipline's C candidates.
      const slots: Float32Array[] = [...this.base];
      for (let d = 0; d < D; d++) {
        for (let k = 0; k < C; k++) {
          const sign = k % 2 === 0 ? 1 : -1;
          const e = eps[d].subarray((k >> 1) * N_PARAMS, ((k >> 1) + 1) * N_PARAMS);
          const p = new Float32Array(N_PARAMS);
          for (let j = 0; j < N_PARAMS; j++) p[j] = this.base[d][j] + sign * o.sigma * e[j];
          slots.push(p);
        }
      }
      const ruleSlot = slots.length;
      slots.push(...this.rules);
      this.ctx.sim.brains.setSlots(slots);
      // Jobs: antithetic partners share their opponents and Hollow packs (less noise).
      const jobs: Job[] = [];
      for (let d = 0; d < D; d++) {
        for (let pr = 0; pr < o.pairs; pr++) {
          const opps = Array.from({ length: o.duels }, () => {
            let x = Math.floor(Math.random() * (D - 1));
            if (x >= d) x++;
            return { x, slot: Math.random() < RULE_SPARS ? ruleSlot + x : x };
          });
          const packs = Array.from({ length: o.gauntlets }, () => TRAIN_PACKS[Math.floor(Math.random() * TRAIN_PACKS.length)]);
          for (const k of [pr * 2, pr * 2 + 1]) {
            const slot = D + d * C + k;
            for (const o of opps) jobs.push({ kind: 'duel', disc: d, cand: k, slot, opp: o.x, oppSlot: o.slot, pack: [] });
            for (const pack of packs) jobs.push({ kind: 'gauntlet', disc: d, cand: k, slot, opp: -1, oppSlot: -1, pack });
          }
        }
      }
      const scores: Score[][] = DISCIPLINES.map(() => Array.from({ length: C }, () => emptyScore()));
      const { timeouts } = await this.runJobs(jobs, o.concurrent, (job, s) => addScore(scores[job.disc][job.cand], job, s), `gen ${this.generation + 1}`);
      // Update each discipline along the rank-weighted noise directions.
      const logDisc: GenLog['disc'] = {};
      const drift: GenLog['drift'] = {};
      for (let d = 0; d < D; d++) {
        const sc = scores[d];
        const duelR = centredRanks(sc.map((s) => mean(s.duel)));
        const gauntR = centredRanks(sc.map((s) => mean(s.gauntlet)));
        const r = sc.map((_, k) => 0.5 * duelR[k] + 0.5 * gauntR[k]);
        // Antithetic: weight of ε_pr is r(+) − r(−).
        const w = Array.from({ length: o.pairs }, (_, pr) => r[pr * 2] - r[pr * 2 + 1]);
        const next = tf.tidy(() => {
          const E = tf.tensor2d(eps[d], [o.pairs, N_PARAMS]);
          const grad = tf.div(tf.reshape(tf.matMul(tf.tensor2d(w, [1, o.pairs]), E), [N_PARAMS]), C * o.sigma);
          const theta = tf.tensor1d(this.base[d]);
          const anchor = tf.tensor1d(this.rules[d]);
          // Gentle pull back toward the rules keeps unused weights from wandering.
          return tf.sub(tf.add(theta, tf.mul(grad, o.lr)), tf.mul(tf.sub(theta, anchor), o.lr * 0.02));
        });
        this.base[d] = Float32Array.from(next.dataSync() as Float32Array);
        next.dispose();
        const tot = sc.reduce(
          (a, s) => ({ w: a.w + s.wins, n: a.n + s.duels, g: a.g + s.gauntlet.reduce((x, y) => x + y, 0), c: a.c + s.clears, de: a.de + s.deaths, gn: a.gn + s.gauntlets }),
          { w: 0, n: 0, g: 0, c: 0, de: 0, gn: 0 },
        );
        logDisc[DISCIPLINES[d].id] = {
          win: round(tot.w / Math.max(1, tot.n)),
          gauntlet: round(tot.g / Math.max(1, tot.gn)),
          clear: round(tot.c / Math.max(1, tot.gn)),
          death: round(tot.de / Math.max(1, tot.gn)),
        };
        let s2 = 0;
        for (let j = 0; j < N_PARAMS; j++) s2 += (this.base[d][j] - this.rules[d][j]) ** 2;
        drift[DISCIPLINES[d].id] = round(Math.sqrt(s2 / N_PARAMS));
      }
      this.generation++;
      this.ctx.sim.brains.generation = this.generation;
      this.log.push({
        generation: this.generation,
        simSeconds: Math.round(this.ctx.sim.time - sim0),
        realSeconds: Math.round((performance.now() - t0) / 1000),
        episodes: jobs.length,
        timeouts,
        disc: logDisc,
        drift,
      });
    }
    this.ctx.sim.brains.setSlots(this.base);
    this.status = this.stopReq ? 'stopped' : 'done';
  }

  // ------------------------------------------------------------ evaluation

  /**
   * Each discipline's trained network against its rival (by default its own untrained rule
   * copy): mirror spars (same discipline) and gauntlets run by each.
   */
  private async evaluate(episodes: number, speed: number, concurrent: number) {
    this.prepareWorld(speed);
    const D = DISCIPLINES.length;
    this.ctx.sim.brains.setSlots([...this.base, ...this.rivals]);
    const jobs: Job[] = [];
    for (let d = 0; d < D; d++) {
      for (let e = 0; e < episodes; e++) {
        jobs.push({ kind: 'duel', disc: d, cand: 0, slot: d, opp: d, oppSlot: D + d, pack: [] });
        if (this.lived) {
          // The same opponents with and without what life has taught.
          const opp = (d + 1 + (e % (D - 1))) % D;
          for (const lived of [true, false]) jobs.push({ kind: 'duel', disc: d, cand: lived ? 2 : 3, slot: d, opp, oppSlot: opp, pack: [], lived });
        }
        const pack = TRAIN_PACKS[e % TRAIN_PACKS.length];
        jobs.push({ kind: 'gauntlet', disc: d, cand: 0, slot: d, opp: -1, oppSlot: -1, pack });
        jobs.push({ kind: 'gauntlet', disc: d, cand: 1, slot: D + d, opp: -1, oppSlot: -1, pack });
      }
    }
    const scores: Score[][] = DISCIPLINES.map(() => [emptyScore(), emptyScore(), emptyScore(), emptyScore()]);
    await this.runJobs(jobs, concurrent, (job, s) => addScore(scores[job.disc][job.cand], job, s), 'eval');
    this.ctx.sim.brains.setSlots(this.base);
    this.status = 'eval done';
    return Object.fromEntries(
      DISCIPLINES.map((dd, d) => {
        const [L, R, after, before] = scores[d];
        return [
          dd.id,
          {
            ...(this.lived && { winAfterLiving: round(after.wins / Math.max(1, after.duels)), winBefore: round(before.wins / Math.max(1, before.duels)) }),
            mirrorWin: round(L.wins / Math.max(1, L.duels)),
            learnedGauntlet: round(mean(L.gauntlet)),
            rulesGauntlet: round(mean(R.gauntlet)),
            learnedClear: round(L.clears / Math.max(1, L.gauntlets)),
            rulesClear: round(R.clears / Math.max(1, R.gauntlets)),
            learnedDeath: round(L.deaths / Math.max(1, L.gauntlets)),
            rulesDeath: round(R.deaths / Math.max(1, R.gauntlets)),
          },
        ];
      }),
    );
  }

  // ------------------------------------------------------------ episodes

  /** Quiet the world: no rifts, no Hollow, everyone benched, sky camera, high speed. */
  private prepareWorld(speed: number): void {
    const { sim } = this.ctx;
    sim.rifts.timer = 1e12;
    for (const a of [...sim.actors]) if ((a instanceof Hollow || a instanceof Minion) && a.alive) sim.kill(a, null, true);
    if (!this.benchedAll) {
      for (const p of sim.people) p.setBenched(this.ctx, true);
      this.benchedAll = true;
    }
    this.handle.setMode('free');
    this.ctx.camera.position.set(0, 3000, 0);
    this.ctx.camera.lookAt(0, 4000, 1);
    this.handle.setSpeed(speed);
  }

  private spots(): Spot[] {
    const realms = [...this.ctx.sim.grounded].sort((a, b) => b.walkRadius - a.walkRadius);
    const out: Spot[] = [];
    realms.forEach((r, i) => {
      if (i % 2 === 0) {
        // Gauntlet realms: one fighter per realm, so packs never mix.
        out.push({ realm: r, x: r.center.x, z: r.center.z, kind: 'gauntlet' });
      } else {
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * Math.PI * 2;
          const rad = r.walkRadius * 0.5;
          out.push({ realm: r, x: r.center.x + Math.cos(ang) * rad, z: r.center.z + Math.sin(ang) * rad, kind: 'duel' });
        }
      }
    });
    return out;
  }

  private async runJobs(
    jobs: Job[],
    concurrent: number,
    onScore: (job: Job, s: { fit: number; win?: boolean; clear?: boolean; died?: boolean }) => void,
    label: string,
  ): Promise<{ timeouts: number }> {
    const { sim } = this.ctx;
    const spots = this.spots();
    const busy = new Set<Spot>();
    const used = new Set<Person>();
    const live: Live[] = [];
    // Shuffle so no discipline waits behind another.
    for (let i = jobs.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [jobs[i], jobs[k]] = [jobs[k], jobs[i]];
    }
    const pending = [...jobs];
    let done = 0;
    let timeouts = 0;
    const pool = (d: number) => sim.people.filter((p) => p.kind === 'wielder' && p.discipline === DISCIPLINES[d]);
    const pools = DISCIPLINES.map((_, d) => pool(d));
    // Anyone who is free, so that all get their share of the fights.
    const free = (d: number, not?: Person) => {
      const idle = pools[d].filter((p) => !used.has(p) && p !== not);
      return idle[Math.floor(Math.random() * idle.length)];
    };

    // Record outcomes at the exact moment they happen (the loop below only looks every frame).
    const origEnd = sim.endDuel.bind(sim);
    sim.endDuel = (a: Person, b: Person, winner: Person | null) => {
      const l = live.find((x) => !x.done && x.b && (x.a === a || x.a === b));
      if (l) {
        l.done = true;
        l.winner = winner;
        l.lead = l.a.hp / l.a.maxHp - l.b!.hp / l.b!.maxHp;
      }
      return origEnd(a, b, winner);
    };
    const origKill = sim.kill.bind(sim);
    sim.kill = (target, src, quiet, cause) => {
      origKill(target, src, quiet, cause);
      for (const l of live) {
        if (l.endAt >= 0 || l.job.kind !== 'gauntlet') continue;
        if (target === l.a || (l.hollow.includes(target as Hollow) && l.hollow.every((h) => !h.alive))) {
          l.endAt = sim.time;
          l.endHp = l.a.alive ? l.a.hp / l.a.maxHp : 0;
        }
      }
    };
    try {
      while (pending.length || live.length) {
        if (this.stopReq && !live.length) break;
        // Finish episodes.
        for (let i = live.length - 1; i >= 0; i--) {
          const l = live[i];
          const age = sim.time - l.start;
          let fin: { fit: number; win?: boolean; clear?: boolean; died?: boolean } | null = null;
          if (l.job.kind === 'duel') {
            const a = l.a;
            const b = l.b!;
            const over = l.done || !a.alive || !b.alive || a.duelWith !== b;
            if (over || age > DUEL_CAP) {
              if (!over) timeouts++;
              const winner = l.winner ?? (!a.alive && b.alive ? b : !b.alive && a.alive ? a : null);
              const lead = l.done ? l.lead : a.alive && b.alive ? a.hp / a.maxHp - b.hp / b.maxHp : 0;
              fin = { fit: (winner === a ? 1 : winner === b ? 0 : 0.5) + 0.25 * lead, win: winner === a };
            }
          } else {
            const a = l.a;
            const total = l.hollow.reduce((s, h) => s + h.maxHp, 0);
            const dealt = l.hollow.reduce((s, h) => s + (h.maxHp - Math.max(0, h.alive ? h.hp : 0)), 0);
            const clear = l.hollow.every((h) => !h.alive);
            const died = !a.alive;
            if (clear || died || age > GAUNTLET_CAP) {
              const took = (l.endAt >= 0 ? l.endAt : sim.time) - l.start;
              let fit = dealt / total;
              if (clear && !died) fit += 0.3 + 0.3 * Math.max(0, 1 - took / GAUNTLET_CAP);
              if (died) fit -= 0.3;
              else fit += 0.2 * (l.endAt >= 0 ? l.endHp : a.hp / a.maxHp);
              fin = { fit, clear, died };
            }
          }
          if (!fin) continue;
          onScore(l.job, fin);
          done++;
          this.endEpisode(l);
          used.delete(l.a);
          if (l.b) used.delete(l.b);
          busy.delete(l.spot);
          live.splice(i, 1);
        }
        // Start episodes.
        let guard = pending.length;
        while (pending.length && live.length < concurrent && guard-- > 0) {
          const job = pending[0];
          const spot = spots.find((s) => s.kind === job.kind && !busy.has(s));
          if (!spot) {
            // No spot of this kind: try a job of the other kind next.
            pending.push(pending.shift()!);
            if (!spots.some((s) => !busy.has(s))) break;
            continue;
          }
          const a = free(job.disc);
          const b = job.kind === 'duel' ? free(job.opp, a) : null;
          if (!a || (job.kind === 'duel' && !b)) {
            pending.push(pending.shift()!);
            continue;
          }
          pending.shift();
          used.add(a);
          if (b) used.add(b);
          busy.add(spot);
          live.push(this.beginEpisode(job, a, b ?? null, spot));
        }
        this.status = `${label}: ${done}/${jobs.length} episodes, ${live.length} running, sim ${Math.round(sim.time)}s`;
        await sleep(60);
      }
    } finally {
      sim.endDuel = origEnd;
      sim.kill = origKill;
      for (const l of live) this.endEpisode(l);
    }
    return { timeouts };
  }

  private beginEpisode(job: Job, a: Person, b: Person | null, spot: Spot): Live {
    const { sim } = this.ctx;
    const r = spot.realm;
    const at = (x: number, z: number) => new THREE.Vector3(x, r.height(x, z), z);
    a.setBenched(this.ctx, false);
    a.brainSlot = job.slot;
    if (job.lived) a.habits = Float32Array.from(this.lived!.schools![DISCIPLINES[job.disc].id].habits);
    const live: Live = { job, a, b, hollow: [], start: sim.time, spot, done: false, winner: null, lead: 0, endAt: -1, endHp: 0 };
    if (job.kind === 'duel' && b) {
      b.setBenched(this.ctx, false);
      b.brainSlot = job.oppSlot;
      // Start 10 m apart, roughly where a natural spar begins.
      const flip = Math.random() < 0.5 ? 1 : -1;
      a.resetAt(r, at(spot.x - 5 * flip, spot.z));
      b.resetAt(r, at(spot.x + 5 * flip, spot.z));
      sim.startDuel(a, b);
    } else {
      a.resetAt(r, at(spot.x, spot.z));
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.min(25, r.walkRadius * 0.6);
      const cx = spot.x + Math.cos(ang) * dist;
      const cz = spot.z + Math.sin(ang) * dist;
      for (const kind of job.pack) {
        const x = cx + (Math.random() - 0.5) * 6;
        const z = cz + (Math.random() - 0.5) * 6;
        const h = new Hollow(this.ctx, kind, r, at(x, z));
        sim.add(h);
        live.hollow.push(h);
      }
    }
    return live;
  }

  private endEpisode(l: Live): void {
    const { sim } = this.ctx;
    for (const h of l.hollow) if (h.alive) sim.kill(h, null, true);
    for (const p of [l.a, l.b]) {
      if (!p) continue;
      for (const a of sim.actors) if (a instanceof Minion && a.alive && a.owner === p) sim.kill(a, null, true);
      p.setBenched(this.ctx, true);
      p.brainSlot = DISCIPLINES.indexOf(p.discipline!);
      if (l.job.lived) p.habits = null;
    }
  }
}

function emptyScore(): Score {
  return { duel: [], gauntlet: [], wins: 0, duels: 0, clears: 0, deaths: 0, gauntlets: 0 };
}

function addScore(s: Score, job: Job, r: { fit: number; win?: boolean; clear?: boolean; died?: boolean }): void {
  if (job.kind === 'duel') {
    s.duel.push(r.fit);
    s.duels++;
    if (r.win) s.wins++;
  } else {
    s.gauntlet.push(r.fit);
    s.gauntlets++;
    if (r.clear) s.clears++;
    if (r.died) s.deaths++;
  }
}

/** Ranks scaled to [-0.5, 0.5] (ties share a rank); robust to the scale of the fitness. */
function centredRanks(v: number[]): number[] {
  const n = v.length;
  if (n < 2) return v.map(() => 0);
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const rank = (i + j) / 2;
    for (let k = i; k <= j; k++) out[idx[k][1]] = rank / (n - 1) - 0.5;
    i = j + 1;
  }
  return out;
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const round = (x: number) => Math.round(x * 1000) / 1000;
